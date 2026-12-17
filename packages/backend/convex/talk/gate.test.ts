// @vitest-environment edge-runtime
/**
 * Talk spends credits instead of needing Plus (#967). Failure modes: a free
 * user with credits can't start a talk or "Say more", or one under the
 * 2-minute minimum can; the hold isn't the smaller of the length cap and the
 * balance; a call under 10 s costs something; a longer one isn't charged its
 * seconds, or is charged twice on a redelivery; a duration past the hold
 * takes the balance below zero; the custom mirror voice reaches a free
 * user's talk, or their pick on the talk screen doesn't.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { VOICE_CATALOG } from "../lib/elevenLabsVoices";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	posthogMock,
	ragMock,
	rateLimiterMock,
	revenuecatMock,
} from "../test/mocks.helpers";
import { must } from "../test/must.helpers";

const TALK_KEY_300 = /^\d+\.300\./;
const TALK_KEY_120 = /^\d+\.120\./;
const TALK_TIME_USED = /talk_time_used/;
const REOPENED_KEY_180 = /^\d+\.180\.r/;

const plus = vi.hoisted(() => ({ on: false }));

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../rag", () => ragMock());
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...rateLimiterMock(),
}));
vi.mock("../revenuecat", () => revenuecatMock(() => plus.on));

beforeEach(() => {
	plus.on = false;
	vi.useFakeTimers({ toFake: ["Date"] });
	// Wednesday 2026-10-21, noon UTC (test users have no timezone → UTC).
	vi.setSystemTime(Date.UTC(2026, 9, 21, 12));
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

const total = async (user: SeededUser) =>
	(await user.t.query(api.credits.balance.mine, { now: Date.now() })).total;

const key = () => ({ secret: crypto.randomUUID(), startedAt: Date.now() });

const startTalk = (user: SeededUser) =>
	user.t.mutation(internal.talk.session.start, key());

interface Opening {
	sessionId: Id<"sessions">;
	talkKey: string;
}

/** The post-call webhook's charge for an opening. */
const settle = (
	user: SeededUser,
	{ sessionId, talkKey }: Opening,
	durationS: number
) =>
	user.root.mutation(internal.talk.time.settle, {
		conversationId: `conv_${talkKey}`,
		durationS,
		talk: { sessionId, talkKey },
	});

/** Spends credits down to `left` with one talk (from the free 300). */
async function spendTo(user: SeededUser, left: number) {
	await settle(user, await startTalk(user), 300 - left);
	expect(await total(user)).toBe(left);
}

/** A talk closed with its mirror delivered, so "Say more" can reopen it. */
async function mirrored(user: SeededUser, opening: Opening) {
	await user.root.run((ctx) =>
		ctx.db.patch("sessions", opening.sessionId, {
			mirrorText: "It's a lot.",
			state: "mirror_delivered",
		})
	);
}

const setPrefs = (user: SeededUser, patch: Partial<Doc<"preferences">>) =>
	user.root.run(async (ctx) => {
		const p = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.unique();
		await ctx.db.patch(
			"preferences",
			must(p, "the preferences row")._id,
			patch
		);
	});

describe("the credits gate (#967)", () => {
	it("a free user with credits starts a talk, holding the smaller of 15 min and the balance", async () => {
		const user = await asNewUser();
		const { talkKey } = await startTalk(user);
		expect(talkKey).toMatch(TALK_KEY_300);
		expect(await total(user)).toBe(0);
	});

	it("starts with exactly the 2-minute minimum, and refuses one under it", async () => {
		const user = await asNewUser();
		await spendTo(user, 120);
		const { talkKey } = await startTalk(user);
		expect(talkKey).toMatch(TALK_KEY_120);

		const other = await asNewUser(2, user.root);
		await spendTo(other, 119);
		await expect(startTalk(other)).rejects.toThrow(TALK_TIME_USED);
	});

	it('"Say more" follows the same rules: free with credits, refused under the minimum', async () => {
		const user = await asNewUser();
		const first = await startTalk(user);
		await settle(user, first, 120);
		await mirrored(user, first);
		const reopened = await user.t.mutation(internal.talk.reopen.start, {
			sessionId: first.sessionId,
			...key(),
		});
		// 5 min cap, 180 left: the balance is the smaller.
		expect(reopened.talkKey).toMatch(REOPENED_KEY_180);

		const other = await asNewUser(2, user.root);
		const theirs = await startTalk(other);
		await settle(other, theirs, 190);
		await mirrored(other, theirs);
		await expect(
			other.t.mutation(internal.talk.reopen.start, {
				sessionId: theirs.sessionId,
				...key(),
			})
		).rejects.toThrow(TALK_TIME_USED);
	});
});

describe("settling a talk in credits (#967)", () => {
	it("a call under 10 s costs nothing", async () => {
		const user = await asNewUser();
		await settle(user, await startTalk(user), 9.9);
		expect(await total(user)).toBe(300);
	});

	it("a longer call is charged its seconds, once, however often the webhook comes", async () => {
		const user = await asNewUser();
		const opening = await startTalk(user);
		await settle(user, opening, 10);
		expect(await total(user)).toBe(290);
		await settle(user, opening, 10);
		expect(await total(user)).toBe(290);

		const other = await asNewUser(2, user.root);
		await settle(other, await startTalk(other), 45.2);
		expect(await total(other)).toBe(254);
	});

	it("a call reported past its hold never takes the balance below zero", async () => {
		const user = await asNewUser();
		await settle(user, await startTalk(user), 1000);
		expect(await total(user)).toBe(0);
		await expect(startTalk(user)).rejects.toThrow(TALK_TIME_USED);
	});
});

describe("reading credits after a talk (#967)", () => {
	it("says a talk's charge is still settling, so the low balance is only for now", async () => {
		const user = await asNewUser();
		const settling = async () =>
			(await user.t.query(api.credits.balance.mine, { now: Date.now() }))
				.settling;
		const opening = await startTalk(user);
		await user.t.mutation(api.talk.session.attachConversation, {
			conversationId: `conv_${opening.talkKey}`,
			sessionId: opening.sessionId,
		});
		expect(await settling()).toBe(false);
		await user.t.mutation(api.talk.session.end, {
			sessionId: opening.sessionId,
		});
		expect(await settling()).toBe(true);
		await settle(user, opening, 60);
		expect(await settling()).toBe(false);
		expect(await total(user)).toBe(240);
	});
});

describe("Plus-only options inside talk (#967)", () => {
	it("the custom mirror voice reaches a talk only with Plus", async () => {
		const user = await asNewUser();
		await setPrefs(user, { voice: "ash" });
		expect((await startTalk(user)).voiceId).toBe(
			VOICE_CATALOG.vesper.elevenLabsId
		);

		const subscriber = await asNewUser(2, user.root);
		await setPrefs(subscriber, { voice: "ash" });
		plus.on = true;
		expect((await startTalk(subscriber)).voiceId).toBe(
			VOICE_CATALOG.ash.elevenLabsId
		);
	});

	it("the voice picked on the talk screen is anyone's", async () => {
		const user = await asNewUser();
		await setPrefs(user, { talkVoice: "wren", voice: "ash" });
		expect((await startTalk(user)).voiceId).toBe(
			VOICE_CATALOG.wren.elevenLabsId
		);
	});
});
