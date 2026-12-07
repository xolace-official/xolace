// @vitest-environment edge-runtime
/**
 * Admin's credits tools (#971): a user's credits, the repeated-refund flag
 * list, goodwill grants and monthly talk usage. Failure modes: a non-admin
 * gets in; a goodwill grant lands in allotted credits (so a refill or Plus
 * ending takes it), lands twice on a double submit, or goes through without
 * a reason; the user's activity doesn't show it; usage counts a talk in the
 * wrong month or tier, or costs it wrongly.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import {
	packEvent,
	postPack,
	refundEvent,
	stubRevenueCat,
} from "../credits/packs.helpers";
import {
	asAdmin,
	asNewUser,
	type asUser,
	makeIdentity,
	type SeededUser,
} from "../test/harness.helpers";

const plus = vi.hoisted(() => ({ on: false }));

// The factories import the helpers themselves: `../credits/packs.helpers`
// sorts first and reaches `revenuecat` before a top-level import would run.
const mocks = vi.hoisted(() => () => import("../test/mocks.helpers"));
vi.mock("../lib/aggregates", async () => (await mocks()).aggregatesMock());
vi.mock("../posthog", async () => (await mocks()).posthogMock());
vi.mock("../rag", async () => (await mocks()).ragMock());
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...(await mocks()).rateLimiterMock(),
}));
vi.mock("../revenuecat", async () =>
	(await mocks()).revenuecatMock(() => plus.on)
);

// Wednesday 2026-10-21, noon UTC (test users have no timezone → UTC).
const MID_OCT = Date.UTC(2026, 9, 21, 12);
const NOV_1 = Date.UTC(2026, 10, 1, 0, 30);
const ADMIN = 9;

const ENTITLEMENT = {
	entitlementId: "xolace-plus",
	isSandbox: false,
	sourceEventType: "INITIAL_PURCHASE",
};

let rc: ReturnType<typeof stubRevenueCat>;

beforeEach(() => {
	plus.on = false;
	rc = stubRevenueCat();
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(MID_OCT);
	vi.stubEnv("ELEVENLABS_AGENTS_API_KEY", "key");
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

const admin = (user: SeededUser) => asAdmin(ADMIN, user.root);

let requests = 0;
const grant = (
	user: SeededUser,
	args: { credits?: number; reason?: string; requestId?: string } = {}
) => {
	requests++;
	return admin(user).mutation(api.admin.credits.grantGoodwill, {
		credits: args.credits ?? 600,
		profileId: user.profileId,
		reason: args.reason ?? "Talk dropped twice on a bad connection",
		requestId: args.requestId ?? `req_${requests}`,
	});
};

const credits = async (user: SeededUser) => {
	const { allotted, purchased } = await user.t.query(api.credits.balance.mine, {
		now: Date.now(),
	});
	return { allotted, purchased };
};

describe("grantGoodwill", () => {
	it("lands in purchased credits and shows in the user's activity as goodwill", async () => {
		const user = await asNewUser();

		await grant(user, { credits: 600 });

		expect(await credits(user)).toEqual({ allotted: 300, purchased: 600 });
		const activity = await user.t.query(api.credits.activity.mine, {});
		expect(activity[0]).toMatchObject({ credits: 600, kind: "goodwill" });
	});

	it("survives the monthly refill", async () => {
		const user = await asNewUser();
		await grant(user, { credits: 600 });

		vi.setSystemTime(NOV_1);

		expect(await credits(user)).toEqual({ allotted: 300, purchased: 600 });
	});

	it("survives Plus starting and ending", async () => {
		const user = await asNewUser();
		await grant(user, { credits: 600 });

		plus.on = true;
		await user.root.mutation(internal.premium.onEntitlementActivated, {
			...ENTITLEMENT,
			appUserId: user.profileId,
		});
		plus.on = false;
		await user.root.mutation(internal.premium.onEntitlementDeactivated, {
			...ENTITLEMENT,
			appUserId: user.profileId,
			sourceEventType: "EXPIRATION",
		});

		expect(await credits(user)).toEqual({ allotted: 300, purchased: 600 });
	});

	it("needs a reason: empty or only spaces is refused and grants nothing", async () => {
		const user = await asNewUser();

		for (const reason of ["", "   \n\t"]) {
			await expect(grant(user, { reason })).rejects.toThrow(/reason/i);
		}

		expect(await credits(user)).toEqual({ allotted: 300, purchased: 0 });
		expect(await grantRows(user)).toEqual([]);
	});

	it("stores the reason trimmed, with the granting admin and the amount", async () => {
		const user = await asNewUser();

		await grant(user, { credits: 120, reason: "  Billing mix-up  " });

		expect(await grantRows(user)).toEqual([
			expect.objectContaining({
				adminClerkUserId: makeIdentity(ADMIN).subject,
				createdAt: MID_OCT,
				credits: 120,
				emotionalProfileId: user.profileId,
				reason: "Billing mix-up",
			}),
		]);
	});

	it("refuses a reason past the limit", async () => {
		const user = await asNewUser();

		await expect(grant(user, { reason: "x".repeat(501) })).rejects.toThrow(
			/reason/i
		);
		await grant(user, { reason: "x".repeat(500) });
	});

	it("refuses credits that are not a whole number from 1 to the cap", async () => {
		const user = await asNewUser();

		for (const bad of [0, -60, 1.5, Number.NaN, 3601]) {
			await expect(grant(user, { credits: bad })).rejects.toThrow(/credits/i);
		}
		await grant(user, { credits: 3600 });

		expect(await credits(user)).toEqual({ allotted: 300, purchased: 3600 });
	});

	it("grants once for a double submit of the same request", async () => {
		const user = await asNewUser();

		const results = await Promise.allSettled([
			grant(user, { requestId: "req_same" }),
			grant(user, { requestId: "req_same" }),
		]);

		const granted = results.map((r) =>
			r.status === "fulfilled" ? r.value : r.reason
		);
		expect(granted.map((g) => g.duplicate).sort()).toEqual([false, true]);
		expect(new Set(granted.map((g) => g.grantId)).size).toBe(1);
		expect(await credits(user)).toEqual({ allotted: 300, purchased: 600 });
		expect(await grantRows(user)).toHaveLength(1);
	});

	it("refuses a request id reused for another user", async () => {
		const user = await asNewUser();
		const other = await asNewUser(2, user.root);
		await grant(user, { requestId: "req_same" });

		await expect(grant(other, { requestId: "req_same" })).rejects.toThrow(
			/request/i
		);
	});

	it("refuses a profile that doesn't exist", async () => {
		const user = await asNewUser();
		await user.root.run((ctx) =>
			ctx.db.delete("emotional_profiles", user.profileId)
		);

		await expect(grant(user)).rejects.toThrow(/no profile/i);
		expect(await grantRows(user)).toEqual([]);
	});
});

const grantRows = (user: SeededUser) =>
	user.root.run((ctx) =>
		ctx.db
			.query("credit_goodwill_grants")
			.withIndex("by_emotionalProfileId", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.collect()
	);

const PACK = "xolace_credits_240";

/** Buys `productId` as `transactionId` and grants it through the webhook. */
async function buy(user: SeededUser, transactionId: string, productId = PACK) {
	rc.buy(user.profileId, { productId, transactionId });
	const res = await postPack(
		user,
		packEvent({
			appUserId: user.profileId,
			id: `evt_buy_${transactionId}`,
			productId,
			transactionId,
		})
	);
	expect(res.status).toBe(200);
}

async function refund(
	user: SeededUser,
	transactionId: string,
	productId = PACK
) {
	const res = await postPack(
		user,
		refundEvent({
			appUserId: user.profileId,
			id: `evt_refund_${transactionId}`,
			productId,
			transactionId,
		})
	);
	expect(res.status).toBe(200);
}

const view = (user: SeededUser, lookup: string) =>
	admin(user).query(api.admin.credits.userCredits, {
		lookup,
		now: Date.now(),
	});

describe("userCredits", () => {
	it("finds a user by Clerk user id or by profile id, and null for neither", async () => {
		const user = await asNewUser();

		const byClerk = await view(user, makeIdentity(1).subject);
		const byProfile = await view(user, user.profileId);

		expect(byClerk?.profileId).toBe(user.profileId);
		expect(byClerk?.clerkUserId).toBe(makeIdentity(1).subject);
		expect(byProfile?.profileId).toBe(user.profileId);
		expect(await view(user, "user_nobody")).toBeNull();
		expect(await view(user, "  ")).toBeNull();
	});

	it("shows both balances, the refill date and the tier", async () => {
		plus.on = true;
		const user = await asNewUser();
		await buy(user, "txn_1");

		const seen = await view(user, user.profileId);

		expect(seen?.tier).toBe("plus");
		expect(seen?.balance).toEqual({
			allotted: 1800,
			purchased: 240,
			refillsOn: "2026-11-01",
			settling: false,
			total: 2040,
		});
	});

	it("reads a new month's refill without writing it", async () => {
		const user = await asNewUser();
		await grant(user, { credits: 60 });
		vi.setSystemTime(NOV_1);

		const seen = await view(user, user.profileId);

		expect(seen?.balance).toMatchObject({ allotted: 300, purchased: 60 });
	});

	it("shows the activity as the user sees it, goodwill and packs included", async () => {
		const user = await asNewUser();
		await buy(user, "txn_1");
		vi.setSystemTime(MID_OCT + 60_000);
		await grant(user, { credits: 120 });

		const seen = await view(user, user.profileId);

		expect(
			seen?.activity.map(({ credits: c, kind }) => ({ credits: c, kind }))
		).toEqual([
			{ credits: 120, kind: "goodwill" },
			{ credits: 240, kind: "pack" },
		]);
	});

	it("shows a talk that cost nothing, which the user's own activity leaves out", async () => {
		const user = await asNewUser();
		vi.setSystemTime(MID_OCT + 60_000);
		await talk(user, 5); // under 10 seconds: all given back

		const seen = await view(user, user.profileId);

		expect(
			seen?.activity.map(({ credits: c, kind, pending }) => ({
				credits: c,
				kind,
				pending,
			}))
		).toEqual([
			{ credits: 0, kind: "talk", pending: false },
			{ credits: 300, kind: "refill", pending: false },
		]);
		const own = await user.t.query(api.credits.activity.mine, {});
		expect(own.map(({ kind }) => kind)).toEqual(["refill"]);
	});

	it("lists pack grants, refunds and goodwill grants newest first, and the flag", async () => {
		const user = await asNewUser();
		await buy(user, "txn_1");
		await buy(user, "txn_2");
		await buy(user, "txn_3", "xolace_credits_1200");
		await refund(user, "txn_1");
		vi.setSystemTime(MID_OCT + 60_000);
		await refund(user, "txn_2");
		await grant(user, { credits: 60, reason: "Refund mix-up" });

		const seen = await view(user, user.profileId);

		expect(seen?.packGrants).toEqual([
			expect.objectContaining({
				credits: 1200,
				productId: "xolace_credits_1200",
				refunded: false,
				transactionId: "txn_3",
			}),
			expect.objectContaining({ refunded: true, transactionId: "txn_2" }),
			expect.objectContaining({ refunded: true, transactionId: "txn_1" }),
		]);
		expect(seen?.packRefunds).toEqual([
			{
				productId: PACK,
				refundedAt: MID_OCT + 60_000,
				requested: 240,
				takenBack: 240,
				transactionId: "txn_2",
			},
			{
				productId: PACK,
				refundedAt: MID_OCT,
				requested: 240,
				takenBack: 240,
				transactionId: "txn_1",
			},
		]);
		expect(seen?.goodwillGrants).toEqual([
			expect.objectContaining({
				adminClerkUserId: makeIdentity(ADMIN).subject,
				credits: 60,
				reason: "Refund mix-up",
			}),
		]);
		expect(seen?.flaggedAt).toBe(MID_OCT + 60_000);
	});

	it("has no flag for a user with one refund", async () => {
		const user = await asNewUser();
		await buy(user, "txn_1");
		await refund(user, "txn_1");

		expect((await view(user, user.profileId))?.flaggedAt).toBeNull();
	});
});

describe("flaggedUsers", () => {
	it("lists users a second refunded pack flagged, newest flag first, with their refund count", async () => {
		const first = await asNewUser();
		const second = await asNewUser(2, first.root);
		const once = await asNewUser(3, first.root);
		for (const [user, txns] of [
			[first, ["a1", "a2", "a3"]],
			[second, ["b1", "b2"]],
			[once, ["c1"]],
		] as const) {
			for (const txn of txns) {
				await buy(user, txn);
			}
		}
		await refund(first, "a1");
		await refund(first, "a2");
		vi.setSystemTime(MID_OCT + 60_000);
		await refund(second, "b1");
		await refund(second, "b2");
		await refund(first, "a3");
		await refund(once, "c1");

		const flagged = await admin(first).query(
			api.admin.credits.flaggedUsers,
			{}
		);

		expect(flagged).toEqual([
			{ flaggedAt: MID_OCT + 60_000, profileId: second.profileId, refunds: 2 },
			{ flaggedAt: MID_OCT, profileId: first.profileId, refunds: 3 },
		]);
	});

	it("counts the gifts a giver had refunded with their packs (#1030)", async () => {
		const giver = await asNewUser();
		const GIFT = "xolace_gift_credits_240";
		await buy(giver, "p1");
		await buy(giver, "g1", GIFT);
		await refund(giver, "p1");
		await refund(giver, "g1", GIFT);

		expect(
			await admin(giver).query(api.admin.credits.flaggedUsers, {})
		).toEqual([{ flaggedAt: MID_OCT, profileId: giver.profileId, refunds: 2 }]);
	});
});

const startTalk = (user: SeededUser) =>
	user.t.mutation(internal.talk.session.start, {
		secret: crypto.randomUUID(),
		startedAt: Date.now(),
	});

async function talk(user: SeededUser, durationS: number) {
	const { sessionId, talkKey } = await startTalk(user);
	await user.root.mutation(internal.talk.time.settle, {
		conversationId: `conv_${talkKey}`,
		durationS,
		talk: { sessionId, talkKey },
	});
}

const usage = (user: SeededUser, months?: number) =>
	admin(user).query(api.admin.credits.talkUsage, { months, now: Date.now() });

describe("talkUsage", () => {
	it("counts settled talks per UTC month and the tier at settle, with estimated cost", async () => {
		const free = await asNewUser();
		await talk(free, 5); // under 10 s: not charged, still counted
		await talk(free, 300);
		plus.on = true;
		const member = await asNewUser(2, free.root);
		await talk(member, 600);
		vi.setSystemTime(NOV_1);
		await talk(member, 90);

		const rows = await usage(free, 2);

		expect(rows).toEqual([
			{
				estimatedCostUsd: 0,
				minutes: 0,
				month: "2026-11",
				seconds: 0,
				talks: 0,
				tier: "free",
				unchargedTalks: 0,
				unreportedTalks: 0,
			},
			{
				// 1.5 min × $0.10 + 1 talk × $0.05
				estimatedCostUsd: 0.2,
				minutes: 1.5,
				month: "2026-11",
				seconds: 90,
				talks: 1,
				tier: "plus",
				unchargedTalks: 0,
				unreportedTalks: 0,
			},
			{
				// 5 min 5 s × $0.10 + 2 talks × $0.05 = $0.6083
				estimatedCostUsd: 0.61,
				minutes: 305 / 60,
				month: "2026-10",
				seconds: 305,
				talks: 2,
				tier: "free",
				unchargedTalks: 1,
				unreportedTalks: 0,
			},
			{
				// 10 min × $0.10 + 1 talk × $0.05
				estimatedCostUsd: 1.05,
				minutes: 10,
				month: "2026-10",
				seconds: 600,
				talks: 1,
				tier: "plus",
				unchargedTalks: 0,
				unreportedTalks: 0,
			},
		]);
	});

	it("counts the seconds talked, under the free minimum and past the hold too", async () => {
		const user = await asNewUser(); // 300 allotted credits
		await talk(user, 7);
		await talk(user, 400.2); // charged its 300-credit hold

		const [october] = (await usage(user, 1)).filter((r) => r.tier === "free");

		expect(october).toMatchObject({
			seconds: 408,
			talks: 2,
			unchargedTalks: 1,
		});
	});

	it("counts a redelivered settle once", async () => {
		const user = await asNewUser();
		const { sessionId, talkKey } = await startTalk(user);
		const settleArgs = {
			conversationId: `conv_${talkKey}`,
			durationS: 120,
			talk: { sessionId, talkKey },
		};
		await user.root.mutation(internal.talk.time.settle, settleArgs);
		await user.root.mutation(internal.talk.time.settle, settleArgs);

		const [october] = await usage(user, 1);

		expect(october).toMatchObject({ seconds: 120, talks: 1, tier: "free" });
	});

	it("leaves out a talk the sweep released, whose use was never reported", async () => {
		const user = await asNewUser();
		await startTalk(user);
		vi.setSystemTime(MID_OCT + 3 * 60 * 60 * 1000);
		await user.root.mutation(internal.talk.time.sweep, {});

		const [october] = (await usage(user, 1)).filter((r) => r.tier === "free");

		expect(october).toMatchObject({
			month: "2026-10",
			talks: 0,
			unreportedTalks: 0, // never connected: the provider billed nothing
		});
	});

	it("counts a connected talk the sweep released as unreported, with no talk or seconds", async () => {
		const user = await asNewUser();
		const { sessionId } = await startTalk(user);
		await user.t.mutation(api.talk.session.attachConversation, {
			conversationId: "conv_lost",
			sessionId,
		});
		vi.setSystemTime(NOV_1 + 3 * 60 * 60 * 1000);
		await user.root.mutation(internal.talk.time.sweep, {});
		await user.root.mutation(internal.talk.time.sweep, {});

		const rows = (await usage(user, 2)).filter((r) => r.tier === "free");

		// In the month it started, once.
		expect(rows).toMatchObject([
			{ month: "2026-11", unreportedTalks: 0 },
			{ estimatedCostUsd: 0, month: "2026-10", talks: 0, unreportedTalks: 1 },
		]);
	});

	it("shows 6 months by default, at most 24", async () => {
		const user = await asNewUser();

		const months = (rows: { month: string }[]) => [
			...new Set(rows.map((r) => r.month)),
		];

		expect(months(await usage(user))).toEqual([
			"2026-10",
			"2026-09",
			"2026-08",
			"2026-07",
			"2026-06",
			"2026-05",
		]);
		expect(months(await usage(user, 100))).toHaveLength(24);
		expect(months(await usage(user, 100)).at(-1)).toBe("2024-11");
	});
});

describe("every function refuses anyone but an admin", () => {
	const calls: [
		string,
		(
			t: ReturnType<typeof asUser>,
			profileId: Id<"emotional_profiles">
		) => Promise<unknown>,
	][] = [
		[
			"userCredits",
			(t, profileId) =>
				t.query(api.admin.credits.userCredits, {
					lookup: profileId,
					now: Date.now(),
				}),
		],
		["flaggedUsers", (t) => t.query(api.admin.credits.flaggedUsers, {})],
		[
			"grantGoodwill",
			(t, profileId) =>
				t.mutation(api.admin.credits.grantGoodwill, {
					credits: 600,
					profileId,
					reason: "Sorry",
					requestId: "req_refused",
				}),
		],
		[
			"talkUsage",
			(t) => t.query(api.admin.credits.talkUsage, { now: Date.now() }),
		],
	];

	it.each(calls)("%s: a signed-in user is forbidden", async (_, call) => {
		const user = await asNewUser();
		await expect(call(user.t, user.profileId)).rejects.toThrow(
			/Admin role required/
		);
	});

	it.each(calls)("%s: a signed-out caller is refused", async (_, call) => {
		const user = await asNewUser();
		await expect(
			call(user.root as unknown as ReturnType<typeof asUser>, user.profileId)
		).rejects.toThrow(/Not authenticated/);
	});

	it("a refused grant grants nothing", async () => {
		const user = await asNewUser();
		await expect(
			user.t.mutation(api.admin.credits.grantGoodwill, {
				credits: 600,
				profileId: user.profileId,
				reason: "Giving myself credits",
				requestId: "req_self",
			})
		).rejects.toThrow();

		expect(await credits(user)).toEqual({ allotted: 300, purchased: 0 });
		expect(await grantRows(user)).toEqual([]);
	});
});
