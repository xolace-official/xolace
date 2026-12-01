// @vitest-environment edge-runtime
/**
 * The monthly allotment (#966), seen through the user's credits query and
 * talk. Failure modes: a new user has nothing to spend, or gets the wrong
 * tier's allotment; a month boundary refills twice, or past the allotment,
 * or a timezone moved west refills the same month again; a hold open across
 * the boundary gives last month's leftover into the new one; Plus starting
 * mid-month adds nothing, or ending leaves Plus's credits behind (a talk
 * open at the time included); an existing weekly Plus user loses this
 * week's time at the switch-over, or a lapsed one keeps Plus's.
 */

import { Credits } from "@clipin/convex-credits";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, components, internal } from "../_generated/api";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	posthogMock,
	ragMock,
	rateLimiterMock,
	revenuecatMock,
} from "../test/mocks.helpers";

const plus = vi.hoisted(() => ({ on: false }));

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../rag", () => ragMock());
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...rateLimiterMock(),
}));
vi.mock("../revenuecat", () => revenuecatMock(() => plus.on));

// Wednesday 2026-10-21, noon UTC (test users have no timezone → UTC).
const MID_OCT = Date.UTC(2026, 9, 21, 12);
// 2026-11-01 00:30 UTC: still October 31 (EDT) in New York.
const NOV_1 = Date.UTC(2026, 10, 1, 0, 30);

const HOUR = 60 * 60 * 1000;

beforeEach(() => {
	plus.on = false;
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(MID_OCT);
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

const credits = (user: SeededUser) =>
	user.t.query(api.credits.balance.mine, { now: Date.now() });

const total = async (user: SeededUser) => (await credits(user)).total;

/** A talk opening: holds up to 15 min of credits, or the balance if smaller. */
const startTalk = (user: SeededUser) =>
	user.t.mutation(internal.talk.session.start, {
		secret: crypto.randomUUID(),
		startedAt: Date.now(),
	});

/** The post-call webhook's charge for an opening. */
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

/** Talks `seconds` (at most 15 min) and settles it. */
async function talk(user: SeededUser, seconds: number) {
	await settle(user, await startTalk(user), seconds);
}

const ENTITLEMENT = {
	entitlementId: "xolace-plus",
	isSandbox: false,
	sourceEventType: "INITIAL_PURCHASE",
};

/** RevenueCat says Plus started: the component's state flips, then the hook fires. */
async function plusStarts(user: SeededUser) {
	plus.on = true;
	await user.root.mutation(internal.premium.onEntitlementActivated, {
		...ENTITLEMENT,
		appUserId: user.profileId,
	});
}

/** RevenueCat says Plus ended (a lapse or a refund). */
async function plusEnds(user: SeededUser) {
	plus.on = false;
	await user.root.mutation(internal.premium.onEntitlementDeactivated, {
		...ENTITLEMENT,
		appUserId: user.profileId,
		sourceEventType: "EXPIRATION",
	});
}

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

describe("the monthly allotment (#966)", () => {
	it("a new user's first read shows the free allotment, refilling next month", async () => {
		const user = await asNewUser();
		expect(await credits(user)).toEqual({
			allotted: 300,
			purchased: 0,
			refillsAt: Date.UTC(2026, 10, 1),
			refillsOn: "2026-11-01",
			settling: false,
			talkMinutes: 5,
			total: 300,
		});
	});

	it("a new Plus user's first read shows the Plus allotment", async () => {
		plus.on = true;
		const user = await asNewUser();
		expect(await credits(user)).toMatchObject({
			allotted: 2400,
			talkMinutes: 40,
			total: 2400,
		});
	});
});

describe("refilling at the month boundary (#966)", () => {
	it("refills to the allotment once per local month, never above it", async () => {
		plus.on = true;
		const user = await asNewUser();
		await talk(user, 600);
		expect(await total(user)).toBe(1800);

		vi.setSystemTime(NOV_1);
		expect(await credits(user)).toMatchObject({
			refillsOn: "2026-12-01",
			total: 2400,
		});
		// A second read (and write) the same month adds nothing.
		await talk(user, 60);
		expect(await total(user)).toBe(2340);
		vi.setSystemTime(NOV_1 + 24 * HOUR);
		expect(await total(user)).toBe(2340);
	});

	it("a timezone moved west never refills the same month twice", async () => {
		plus.on = true;
		const user = await asNewUser();
		vi.setSystemTime(NOV_1);
		await talk(user, 600); // refills UTC's November
		expect(await total(user)).toBe(1800);

		// In New York it's still October 31: no refill, no step back.
		await moveTo(user, "America/New_York");
		await talk(user, 0);
		expect(await credits(user)).toMatchObject({
			refillsOn: "2026-12-01",
			total: 1800,
		});

		// New York's November is the month already refilled.
		vi.setSystemTime(NOV_1 + 5 * HOUR);
		await talk(user, 0);
		expect(await total(user)).toBe(1800);
	});

	it("a hold open across the boundary forfeits its unused part", async () => {
		plus.on = true;
		const user = await asNewUser();
		vi.setSystemTime(NOV_1 - 2 * HOUR); // October 31, 22:30
		const open = await startTalk(user); // holds 900 of October's 2400
		expect(await total(user)).toBe(1500);

		vi.setSystemTime(NOV_1);
		expect(await total(user)).toBe(2400);
		await settle(user, open, 100);
		// Its unused 800 was October's: forfeited, not added to November's.
		expect(await total(user)).toBe(2400);
	});
});

describe("Plus starting and ending (#966)", () => {
	it("Plus starting mid-month tops allotted credits up to the Plus allotment", async () => {
		const user = await asNewUser();
		await plusEnds(user); // a free user whose month is already refilled
		expect(await total(user)).toBe(300);
		await plusStarts(user);
		expect(await credits(user)).toMatchObject({ talkMinutes: 40, total: 2400 });
	});

	it("Plus ending clamps allotted credits to the free allotment, and starting again tops up", async () => {
		plus.on = true;
		const user = await asNewUser();
		await talk(user, 600);
		await plusEnds(user);
		expect(await total(user)).toBe(300);
		// Back the same month: the new start has its own key, so it lands.
		await plusStarts(user);
		expect(await total(user)).toBe(2400);
	});

	it("Plus ending leaves credits already under the free allotment alone", async () => {
		plus.on = true;
		const user = await asNewUser();
		for (const _ of [1, 2]) {
			await talk(user, 900);
		}
		await talk(user, 400); // 200 left
		expect(await total(user)).toBe(200);
		await plusEnds(user);
		expect(await total(user)).toBe(200);
	});

	it("Plus ending during a talk: what the talk gives back doesn't lift credits past the free allotment", async () => {
		plus.on = true;
		const user = await asNewUser();
		const open = await startTalk(user); // holds 900, 1500 left
		await plusEnds(user);
		expect(await total(user)).toBe(0); // the open hold counts toward the 300
		await settle(user, open, 100); // 800 comes back
		expect(await total(user)).toBe(300);
	});

	it("a deactivation while Plus is still active leaves credits alone", async () => {
		plus.on = true;
		const user = await asNewUser();
		await user.root.mutation(internal.premium.onEntitlementDeactivated, {
			...ENTITLEMENT,
			appUserId: user.profileId,
			sourceEventType: "EXPIRATION",
		});
		expect(await total(user)).toBe(2400);
	});
});

describe("existing users at the switch-over (#966)", () => {
	it("a weekly Plus user's first read keeps this week's time and moves to the Plus allotment", async () => {
		plus.on = true;
		const user = await asNewUser();
		// Before #966: 600 of the week's 900 left, marked by the weekly marker.
		await user.root.run(async (ctx) => {
			await new Credits(components.credits).grant(ctx, {
				amount: 600,
				key: `talk:${user.profileId}:week:2026-10-19`,
				owner: user.profileId,
				reason: "weekly talk time",
				reference: "2026-10-19",
			});
			await ctx.db.patch("emotional_profiles", user.profileId, {
				talkWeekOf: "2026-10-19",
			});
		});
		expect(await total(user)).toBe(2400);
		await talk(user, 60);
		expect(await total(user)).toBe(2340);
	});

	it("a user who lapsed from Plus before the switch-over drops to the free allotment", async () => {
		const user = await asNewUser();
		// Before #966: 900 left from a Plus week; Plus ended without a clamp.
		await user.root.run(async (ctx) => {
			await new Credits(components.credits).grant(ctx, {
				amount: 900,
				key: `talk:${user.profileId}:week:2026-10-19`,
				owner: user.profileId,
				reason: "weekly talk time",
				reference: "2026-10-19",
			});
			await ctx.db.patch("emotional_profiles", user.profileId, {
				talkWeekOf: "2026-10-19",
			});
		});
		expect(await credits(user)).toMatchObject({ allotted: 300, total: 300 });
		await plusEnds(user); // a write: the refill lands at 300 too
		expect(await total(user)).toBe(300);
	});

	it("talk.time.left keeps its contract: the balance, and the next monthly refill", async () => {
		plus.on = true;
		const user = await asNewUser();
		expect(await user.t.query(api.talk.time.left, { now: Date.now() })).toEqual(
			{
				resetsAt: Date.UTC(2026, 10, 1),
				secondsLeft: 2400,
				settling: false,
				week: "2026-10-01",
			}
		);
	});
});
