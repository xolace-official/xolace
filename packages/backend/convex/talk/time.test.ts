// @vitest-environment edge-runtime
/**
 * Talk time (#596), now credits refilled monthly (#966). Failure modes: a
 * new Plus person has no time to start; the monthly refill runs twice, or a
 * talk open at the refill eats into the new month, or its refund (or a
 * sweep) pushes the balance past the allotment; a talk starts with under
 * 2 min left (#967), or reserves more
 * than is left; a webhook redelivery charges twice; a duration past the
 * reservation over-refunds, a 0 s talk throws on a 0 refund; a lost webhook
 * holds the minutes forever; a talk that never connected blocks the retry; a
 * long non-crisis talk raises no alert.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { dayStartMs } from "../streaks/activityLog";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	posthogMock,
	ragMock,
	rateLimiterMock,
	revenuecatMock,
} from "../test/mocks.helpers";

const stub = vi.hoisted(() => ({ capture: vi.fn(async () => {}) }));

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => ({
	...posthogMock(),
	posthog: { capture: stub.capture },
}));
vi.mock("../rag", () => ragMock());
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...rateLimiterMock(),
}));
vi.mock("../revenuecat", () => revenuecatMock(() => true));

const SECRET = "wsec_test";
const HOUR = 60 * 60 * 1000;
// Wednesday 2026-10-21, noon UTC (test users have no timezone → UTC).
const WED = Date.UTC(2026, 9, 21, 12);
// The next month's first half hour, UTC.
const NEXT_MONTH = Date.UTC(2026, 10, 1, 0, 30);

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(WED);
	stub.capture.mockClear();
	vi.stubEnv("ELEVENLABS_WEBHOOK_SECRET", SECRET);
	vi.stubEnv("ELEVENLABS_AGENTS_API_KEY", "key");
	vi.stubGlobal(
		"fetch",
		vi.fn(async () => new Response(null, { status: 200 }))
	);
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

const left = async (user: SeededUser) => {
	const time = await user.t.query(api.talk.time.left, { now: Date.now() });
	return time && { secondsLeft: time.secondsLeft };
};

async function startTalk(user: SeededUser) {
	const { sessionId, talkKey } = await user.t.mutation(
		internal.talk.session.start,
		{
			secret: crypto.randomUUID(),
			startedAt: Date.now(),
		}
	);
	return { sessionId, talkKey };
}

async function attach(
	user: SeededUser,
	sessionId: Id<"sessions">,
	conversationId: string
) {
	await user.t.mutation(api.talk.session.attachConversation, {
		conversationId,
		sessionId,
	});
}

async function sign(body: string) {
	const t = Math.floor(Date.now() / 1000);
	const key = await crypto.subtle.importKey(
		"raw",
		new TextEncoder().encode(SECRET),
		{ hash: "SHA-256", name: "HMAC" },
		false,
		["sign"]
	);
	const digest = await crypto.subtle.sign(
		"HMAC",
		key,
		new TextEncoder().encode(`${t}.${body}`)
	);
	const hex = Array.from(new Uint8Array(digest), (b) =>
		b.toString(16).padStart(2, "0")
	).join("");
	return `t=${t},v0=${hex}`;
}

async function webhook(
	user: SeededUser,
	conversationId: string,
	durationS: number,
	extraBody?: { sessionId: string; talkKey: string }
) {
	const body = JSON.stringify({
		data: {
			conversation_id: conversationId,
			conversation_initiation_client_data: extraBody && {
				custom_llm_extra_body: extraBody,
			},
			metadata: { call_duration_secs: durationS },
		},
		type: "post_call_transcription",
	});
	const res = await user.root.fetch("/webhooks/elevenlabs", {
		body,
		headers: { "ElevenLabs-Signature": await sign(body) },
		method: "POST",
	});
	expect(res.status).toBe(200);
}

describe("dayStartMs", () => {
	it("lands on local midnight either side of a DST change", () => {
		expect(dayStartMs("2026-10-26", "UTC")).toBe(Date.UTC(2026, 9, 26));
		expect(dayStartMs("2026-10-26", "America/New_York")).toBe(
			Date.UTC(2026, 9, 26, 4)
		); // EDT
		expect(dayStartMs("2026-11-02", "America/New_York")).toBe(
			Date.UTC(2026, 10, 2, 5)
		); // EST
		expect(dayStartMs("2026-10-26", "Asia/Tokyo")).toBe(
			Date.UTC(2026, 9, 25, 15)
		);
	});
});

describe("talk time (#596, monthly since #966)", () => {
	it("a new Plus person has the Plus allotment, and a talk reserves its ceiling", async () => {
		const user = await asNewUser();
		expect(await left(user)).toEqual({ secondsLeft: 1800 });
		const { talkKey } = await startTalk(user);
		expect(talkKey).toMatch(/^\d+\.900\./);
		expect(await left(user)).toEqual({ secondsLeft: 900 });
	});

	it("charges the reported duration and refunds the rest, once", async () => {
		const user = await asNewUser();
		const { sessionId } = await startTalk(user);
		await attach(user, sessionId, "conv_1");
		await webhook(user, "conv_1", 300.4);
		expect(await left(user)).toEqual({ secondsLeft: 1499 });
		await webhook(user, "conv_1", 300.4);
		expect(await left(user)).toEqual({ secondsLeft: 1499 });
	});

	it("releases a talk with nothing used, and never refunds past the reservation", async () => {
		const user = await asNewUser();
		const a = await startTalk(user);
		await attach(user, a.sessionId, "conv_a");
		await webhook(user, "conv_a", 0);
		expect(await left(user)).toEqual({ secondsLeft: 1800 });

		const b = await startTalk(user);
		await attach(user, b.sessionId, "conv_b");
		await webhook(user, "conv_b", 1200);
		expect(await left(user)).toEqual({ secondsLeft: 900 });
	});

	it("limits a talk to what's left, and refuses one under 2 min", async () => {
		const user = await asNewUser();
		for (const [id, durationS] of [
			["conv_a1", 900],
			["conv_a2", 300],
		] as const) {
			const a = await startTalk(user);
			await attach(user, a.sessionId, id);
			await webhook(user, id, durationS);
		}
		const b = await startTalk(user);
		expect(b.talkKey).toMatch(/^\d+\.600\./);
		await attach(user, b.sessionId, "conv_b");
		await webhook(user, "conv_b", 481);
		expect(await left(user)).toEqual({ secondsLeft: 119 });
		await expect(startTalk(user)).rejects.toThrow(/talk_time_used/);
	});

	it("tops up to the allotment on the local 1st; last month's open talk neither counts nor refunds", async () => {
		const user = await asNewUser();
		for (const [id, durationS] of [
			["conv_a1", 900],
			["conv_a2", 300],
		] as const) {
			const a = await startTalk(user);
			await attach(user, a.sessionId, id);
			await webhook(user, id, durationS);
		}
		const b = await startTalk(user); // holds the remaining 600
		await attach(user, b.sessionId, "conv_b");

		vi.setSystemTime(NEXT_MONTH);
		expect(await left(user)).toEqual({ secondsLeft: 1800 });
		await webhook(user, "conv_b", 100);
		// Its unused 500 was last month's: forfeited, not added to the new 1800.
		expect(await left(user)).toEqual({ secondsLeft: 1800 });

		// A second read the same month doesn't top up again.
		const c = await startTalk(user);
		await attach(user, c.sessionId, "conv_c");
		await webhook(user, "conv_c", 60);
		expect(await left(user)).toEqual({ secondsLeft: 1740 });
	});

	it("a lost webhook from last month is swept without landing on the new month", async () => {
		const user = await asNewUser();
		const { sessionId } = await startTalk(user);
		await attach(user, sessionId, "conv_lost_sun");
		vi.setSystemTime(NEXT_MONTH + 3 * HOUR);
		await user.root.mutation(internal.talk.time.sweep, {});
		expect(await left(user)).toEqual({ secondsLeft: 1800 });
	});

	it("the sweeper releases a reservation whose webhook never came", async () => {
		const user = await asNewUser();
		const { sessionId } = await startTalk(user);
		await attach(user, sessionId, "conv_lost");
		vi.setSystemTime(WED + 3 * HOUR);
		await user.root.mutation(internal.talk.time.sweep, {});
		expect(await left(user)).toEqual({ secondsLeft: 1800 });
	});

	it("a talk that closes without connecting gives its time back at once", async () => {
		const user = await asNewUser();
		const { sessionId } = await startTalk(user); // no conversation, nothing said
		expect(await user.t.mutation(api.talk.session.end, { sessionId })).toBe(
			false
		);
		expect(await left(user)).toEqual({ secondsLeft: 1800 });
		const retry = await startTalk(user);
		expect(retry.talkKey).toMatch(/^\d+\.900\./);
	});

	it("charges a talk the client never attached, from the echoed extra body", async () => {
		const user = await asNewUser();
		const { sessionId, talkKey } = await startTalk(user);
		await webhook(user, "conv_unattached", 120, { sessionId: "nope", talkKey });
		expect(await left(user)).toEqual({ secondsLeft: 900 }); // a wrong id charges nothing
		await webhook(user, "conv_unattached", 120, {
			sessionId,
			talkKey: "wrong",
		});
		expect(await left(user)).toEqual({ secondsLeft: 900 }); // nor a wrong key
		await webhook(user, "conv_unattached", 120, { sessionId, talkKey });
		expect(await left(user)).toEqual({ secondsLeft: 1680 });
		// The key also attaches it, so their copy is deleted (not left forever).
		expect(fetch).toHaveBeenCalledWith(
			expect.stringContaining("conv_unattached"),
			expect.objectContaining({ method: "DELETE" })
		);
		expect(
			await user.t.query(internal.talk.provider.isPending, {
				conversationId: "conv_unattached",
			})
		).toBe(false);
	});

	it("a late webhook still gets a released talk's copy deleted", async () => {
		const user = await asNewUser();
		const { sessionId, talkKey } = await startTalk(user); // app died before attaching
		await user.t.mutation(api.talk.session.end, { sessionId }); // idle close releases it
		await webhook(user, "conv_late", 120, { sessionId, talkKey });
		expect(await left(user)).toEqual({ secondsLeft: 1800 }); // nothing left to charge
		expect(fetch).toHaveBeenCalledWith(
			expect.stringContaining("conv_late"),
			expect.objectContaining({ method: "DELETE" })
		);
	});

	it("says a talk's charge is still settling once it has ended", async () => {
		const user = await asNewUser();
		const { sessionId } = await startTalk(user);
		await attach(user, sessionId, "conv_s");
		expect(
			(await user.t.query(api.talk.time.left, { now: Date.now() }))?.settling
		).toBe(false);
		await user.t.mutation(api.talk.session.end, { sessionId });
		expect(
			(await user.t.query(api.talk.time.left, { now: Date.now() }))?.settling
		).toBe(true);
		await webhook(user, "conv_s", 60);
		expect(await user.t.query(api.talk.time.left, { now: Date.now() })).toEqual(
			{
				resetsAt: Date.UTC(2026, 10, 1),
				secondsLeft: 1740,
				settling: false,
				week: "2026-10-01",
			}
		);
	});

	it("alerts on a talk reported past 16 min", async () => {
		const user = await asNewUser();
		const { sessionId } = await startTalk(user);
		await attach(user, sessionId, "conv_long");
		await webhook(user, "conv_long", 17 * 60);
		expect(stub.capture).toHaveBeenCalledWith(
			expect.anything(),
			expect.objectContaining({ event: "talk_duration_alert" })
		);
	});
});
