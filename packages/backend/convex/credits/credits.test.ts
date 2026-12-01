// @vitest-environment edge-runtime
/**
 * Credits behind talk (#973): the ledger rules the credits module owns, seen
 * through talk's functions. `talk/time.test.ts` covers the everyday path;
 * these pin the corners it doesn't. The period is the local month since
 * #966 (`balance.test.ts` covers the allotment). Failure modes: off Plus,
 * `talk.time.left` shows a number; a timezone moved west steps the period
 * marker back, so the same period refills twice; a talk that never
 * connected, closed after the period ends, gives last period's hold back
 * into the new one.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	posthogMock,
	ragMock,
	rateLimiterMock,
	revenuecatMock,
} from "../test/mocks.helpers";

const plus = vi.hoisted(() => ({ on: true }));

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../rag", () => ragMock());
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...rateLimiterMock(),
}));
vi.mock("../revenuecat", () => revenuecatMock(() => plus.on));

// Wednesday 2026-10-21, noon UTC (test users have no timezone → UTC).
const WED = Date.UTC(2026, 9, 21, 12);
// November 1, 00:30 UTC: still October 31 (EDT) in New York.
const NEXT_MONTH = Date.UTC(2026, 10, 1, 0, 30);
const HOUR = 60 * 60 * 1000;

beforeEach(() => {
	plus.on = true;
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(WED);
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

const secondsLeft = async (user: SeededUser) =>
	(await user.t.query(api.talk.time.left, { now: Date.now() }))?.secondsLeft;

const startTalk = (user: SeededUser) =>
	user.t.mutation(internal.talk.session.start, {
		secret: crypto.randomUUID(),
		startedAt: Date.now(),
	});

const settle = (
	user: SeededUser,
	{ sessionId, talkKey }: { sessionId: string; talkKey: string },
	durationS: number
) =>
	user.root.mutation(internal.talk.time.settle, {
		conversationId: `conv_${talkKey}`,
		durationS,
		talk: { sessionId, talkKey },
	});

const moveTo = (user: SeededUser, timezone: string) =>
	user.root.run(async (ctx) => {
		const prefs = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.unique();
		if (!prefs) {
			throw new Error("no preferences");
		}
		await ctx.db.patch("preferences", prefs._id, {
			notifications: { ...prefs.notifications, timezone },
		});
	});

describe("credits behind talk (#973)", () => {
	it("off Plus, talk time is not shown", async () => {
		const user = await asNewUser();
		plus.on = false;
		expect(
			await user.t.query(api.talk.time.left, { now: Date.now() })
		).toBeNull();
	});

	it("a timezone moved west never refills the same month twice", async () => {
		const user = await asNewUser();
		vi.setSystemTime(NEXT_MONTH);
		const a = await startTalk(user); // refills UTC's November
		await settle(user, a, 600);
		expect(await secondsLeft(user)).toBe(1800);

		// In New York it's still October: no refill, no step back.
		await moveTo(user, "America/New_York");
		const b = await startTalk(user);
		await settle(user, b, 0);
		expect(await secondsLeft(user)).toBe(1800);

		// New York's November is the month already refilled.
		vi.setSystemTime(NEXT_MONTH + 5 * HOUR);
		expect(await secondsLeft(user)).toBe(1800);
	});

	it("a talk that never connected, closed after the 1st, forfeits last month's hold", async () => {
		const user = await asNewUser();
		const a = await startTalk(user); // holds 900, never connects
		vi.setSystemTime(NEXT_MONTH);
		await startTalk(user); // refills the new month and holds 900 of it
		expect(await secondsLeft(user)).toBe(1500);
		await user.t.mutation(api.talk.session.end, { sessionId: a.sessionId });
		expect(await secondsLeft(user)).toBe(1500);
	});
});
