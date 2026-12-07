// @vitest-environment edge-runtime
/**
 * Refunded credit packs and account rules (#969), with RevenueCat's REST API
 * stubbed. Failure modes: a refund takes credits twice (a redelivery, a new
 * event for the same transaction); it takes allotted credits, or more than
 * is left; it spares goodwill credits while the pack's own are spent; it
 * takes from whoever the event names rather than whoever was
 * granted; a refund seen before its grant lets the grant through later; a
 * refund lowers `bought` and strands the app's pack sheet; the repeated-
 * refund flag is set on the first refund, or by a redelivery; a TRANSFER
 * moves credits, or lets a second profile claim a pack already granted.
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
import { grantGoodwill, grantPack } from "./credits";
import {
	packEvent,
	postPack,
	refundEvent,
	stubRevenueCat,
	transferEvent,
} from "./packs.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../rag", () => ragMock());
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...rateLimiterMock(),
}));
vi.mock("../revenuecat", () => revenuecatMock(false));

const PACK = "xolace_credits_240";
const BIG_PACK = "xolace_credits_1200";
let rc: ReturnType<typeof stubRevenueCat>;

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(Date.UTC(2026, 9, 21, 12));
	vi.stubEnv("ELEVENLABS_AGENTS_API_KEY", "key");
	rc = stubRevenueCat();
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

const credits = async (user: SeededUser) => {
	const { allotted, purchased, total } = await user.t.query(
		api.credits.balance.mine,
		{ now: Date.now() }
	);
	return { allotted, purchased, total };
};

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

const refund = (
	user: SeededUser,
	id: string,
	transactionId: string,
	extra: { productId?: string; cancelReason?: string; appUserId?: string } = {}
) =>
	postPack(
		user,
		refundEvent({
			appUserId: extra.appUserId ?? user.profileId,
			cancelReason: extra.cancelReason,
			id,
			productId: extra.productId ?? PACK,
			transactionId,
		})
	);

const refundsOf = (user: SeededUser, transactionId: string) =>
	user.root.run((ctx) =>
		ctx.db
			.query("credit_pack_refunds")
			.withIndex("by_transactionId", (q) =>
				q.eq("transactionId", transactionId)
			)
			.collect()
	);

describe("a refunded pack (#969)", () => {
	it("takes its credits back from purchased credits, never allotted", async () => {
		const user = await asNewUser();
		await buy(user, "txn_1");
		expect(await credits(user)).toEqual({
			allotted: 300,
			purchased: 240,
			total: 540,
		});

		expect((await refund(user, "evt_r1", "txn_1")).status).toBe(200);
		expect(await credits(user)).toEqual({
			allotted: 300,
			purchased: 0,
			total: 300,
		});
	});
});

describe("a refund taken back exactly once (#969)", () => {
	it("takes nothing more on a redelivery or a new event for the same transaction", async () => {
		const user = await asNewUser();
		await buy(user, "txn_1");
		await buy(user, "txn_2");

		await refund(user, "evt_r1", "txn_1");
		expect((await refund(user, "evt_r1", "txn_1")).status).toBe(200);
		expect((await refund(user, "evt_r2", "txn_1")).status).toBe(200);
		expect(await credits(user)).toMatchObject({ purchased: 240 });
		expect(await refundsOf(user, "txn_1")).toEqual([
			expect.objectContaining({
				emotionalProfileId: user.profileId,
				eventId: "evt_r1",
				productId: PACK,
				requested: 240,
				takenBack: 240,
			}),
		]);
	});

	it("takes back each refunded pack's own credits", async () => {
		const user = await asNewUser();
		await buy(user, "txn_1");
		await buy(user, "txn_2", BIG_PACK);
		await refund(user, "evt_r2", "txn_2", { productId: BIG_PACK });
		expect(await credits(user)).toEqual({
			allotted: 300,
			purchased: 240,
			total: 540,
		});
	});
});

describe("a refund floored at zero (#969)", () => {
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

	it("takes only what is left once some was spent, and never allotted credits", async () => {
		const user = await asNewUser();
		await buy(user, "txn_1", BIG_PACK); // 300 allotted + 1200 purchased
		await settle(user, await startTalk(user), 700); // 300 allotted, 400 purchased
		expect(await credits(user)).toEqual({
			allotted: 0,
			purchased: 800,
			total: 800,
		});

		await refund(user, "evt_r1", "txn_1", { productId: BIG_PACK });
		expect(await credits(user)).toEqual({
			allotted: 0,
			purchased: 0,
			total: 0,
		});
		expect(await refundsOf(user, "txn_1")).toEqual([
			expect.objectContaining({ requested: 1200, takenBack: 800 }),
		]);
	});

	it("takes from what other packs left before going to zero", async () => {
		const user = await asNewUser();
		await buy(user, "txn_1", BIG_PACK);
		await buy(user, "txn_2");
		await settle(user, await startTalk(user), 900); // 300 + 600 purchased
		await refund(user, "evt_r1", "txn_1", { productId: BIG_PACK });
		// 840 left, 1200 asked: all of it goes, the other pack's included.
		expect(await credits(user)).toMatchObject({ purchased: 0 });
	});

	it("takes goodwill credits for a pack already spent: purchased credits are one balance", async () => {
		const user = await asNewUser();
		await buy(user, "txn_1"); // 300 allotted + 240 purchased
		await settle(user, await startTalk(user), 500); // 300 allotted, 200 purchased
		await user.root.run((ctx) =>
			grantGoodwill(ctx, {
				credits: 600,
				grantId: "grant_1",
				profileId: user.profileId,
			})
		);
		expect(await credits(user)).toMatchObject({ purchased: 640 });

		await refund(user, "evt_r1", "txn_1");
		// 40 of the pack left, 240 asked: the other 200 comes out of the grant.
		expect(await credits(user)).toMatchObject({ purchased: 400 });
		expect(await refundsOf(user, "txn_1")).toEqual([
			expect.objectContaining({ requested: 240, takenBack: 240 }),
		]);
	});

	it("takes what a talk in progress held once it gives it back", async () => {
		const user = await asNewUser();
		await buy(user, "txn_1", BIG_PACK);
		const opening = await startTalk(user); // holds 300 allotted + 600 purchased
		expect(await credits(user)).toMatchObject({ purchased: 600 });

		await refund(user, "evt_r1", "txn_1", { productId: BIG_PACK });
		expect(await credits(user)).toMatchObject({ purchased: 0 });
		expect(await refundsOf(user, "txn_1")).toEqual([
			expect.objectContaining({ owed: 600, requested: 1200, takenBack: 600 }),
		]);

		await settle(user, opening, 400); // 300 allotted, 100 purchased used
		expect(await credits(user)).toEqual({
			allotted: 0,
			purchased: 0,
			total: 0,
		});
		// The 100 the talk used were spent: nothing more is owed.
		expect(await refundsOf(user, "txn_1")).toEqual([
			expect.objectContaining({ owed: 0, requested: 1200, takenBack: 1100 }),
		]);
	});

	it("owes nothing a talk in progress couldn't give back, and leaves later packs", async () => {
		const user = await asNewUser();
		await buy(user, "txn_1"); // 300 allotted + 240 purchased
		const opening = await startTalk(user); // holds all 540
		await refund(user, "evt_r1", "txn_1");
		expect(await refundsOf(user, "txn_1")).toEqual([
			expect.objectContaining({ owed: 240, requested: 240, takenBack: 0 }),
		]);

		await buy(user, "txn_2");
		await settle(user, opening, 500); // 300 allotted, 200 purchased used
		// 40 given back and taken; the second pack's 240 stay.
		expect(await credits(user)).toMatchObject({ purchased: 240 });
		expect(await refundsOf(user, "txn_1")).toEqual([
			expect.objectContaining({ owed: 0, takenBack: 40 }),
		]);

		const later = await startTalk(user);
		await settle(user, later, 0);
		expect(await credits(user)).toMatchObject({ purchased: 240 });
	});
});

describe("a refund seen before its grant (#969)", () => {
	it("records the refund and takes nothing", async () => {
		const user = await asNewUser();
		expect((await refund(user, "evt_r1", "txn_1")).status).toBe(200);
		expect(await credits(user)).toMatchObject({ purchased: 0 });
		expect(await refundsOf(user, "txn_1")).toEqual([
			expect.objectContaining({ requested: 0, takenBack: 0 }),
		]);
		expect((await refundsOf(user, "txn_1"))[0]?.emotionalProfileId).toBe(
			undefined
		);
	});

	it("keeps a late webhook from granting it, even while RevenueCat still lists it owned", async () => {
		const user = await asNewUser();
		rc.buy(user.profileId, { productId: PACK, transactionId: "txn_1" });
		await refund(user, "evt_r1", "txn_1");

		const late = packEvent({
			appUserId: user.profileId,
			id: "evt_1",
			productId: PACK,
			transactionId: "txn_1",
		});
		expect((await postPack(user, late)).status).toBe(200);
		expect(await credits(user)).toMatchObject({ purchased: 0 });
		const events = await user.root.run((ctx) =>
			ctx.db
				.query("credit_pack_events")
				.withIndex("by_eventId", (q) => q.eq("eventId", "evt_1"))
				.collect()
		);
		expect(events).toEqual([
			expect.objectContaining({ outcome: "not_grantable" }),
		]);
	});

	it("keeps a later claim from granting it", async () => {
		const user = await asNewUser();
		rc.buy(user.profileId, { productId: PACK, transactionId: "txn_1" });
		await refund(user, "evt_r1", "txn_1");
		expect(await user.t.action(api.credits.packs.claim, {})).toEqual({
			credits: 0,
		});
		expect(await credits(user)).toMatchObject({ purchased: 0 });
	});
});

describe("what a refund leaves alone (#969)", () => {
	it("never lowers the credits the caller's packs have brought", async () => {
		const user = await asNewUser();
		await buy(user, "txn_1");
		await buy(user, "txn_2", BIG_PACK);
		await refund(user, "evt_r1", "txn_1");
		expect(await user.t.query(api.credits.packs.bought, {})).toEqual({
			credits: 1440,
		});
	});

	it("ignores the cancellation reasons only a subscription can have", async () => {
		const user = await asNewUser();
		await buy(user, "txn_1");
		for (const [id, cancelReason] of [
			["evt_c1", "UNSUBSCRIBE"],
			["evt_c2", "BILLING_ERROR"],
			["evt_c3", "PRICE_INCREASE"],
		] as const) {
			expect((await refund(user, id, "txn_1", { cancelReason })).status).toBe(
				200
			);
		}
		expect(await credits(user)).toMatchObject({ purchased: 240 });
		expect(await refundsOf(user, "txn_1")).toEqual([]);
	});

	it("takes back a pack revoked by the developer or cancelled for no stated reason", async () => {
		const user = await asNewUser();
		await buy(user, "txn_1");
		await buy(user, "txn_2");
		await refund(user, "evt_r1", "txn_1", {
			cancelReason: "DEVELOPER_INITIATED",
		});
		await refund(user, "evt_r2", "txn_2", { cancelReason: "UNKNOWN" });
		expect(await credits(user)).toMatchObject({ purchased: 0 });
	});

	it("records nothing for a refunded subscription", async () => {
		const user = await asNewUser();
		await buy(user, "txn_1");
		const res = await refund(user, "evt_p1", "txn_plus", {
			productId: "xolace_plus_monthly",
		});
		expect(res.status).toBe(200);
		expect(await refundsOf(user, "txn_plus")).toEqual([]);
		expect(await credits(user)).toMatchObject({ purchased: 240 });
	});

	it("takes back a granted pack no longer in the catalogue", async () => {
		const user = await asNewUser();
		const retired = "xolace_credits_600";
		await user.root.run(async (ctx) => {
			const pack = {
				credits: 600,
				productId: retired,
				profileId: user.profileId,
				transactionId: "txn_old",
			};
			await grantPack(ctx, pack);
			await ctx.db.insert("credit_pack_grants", {
				credits: 600,
				emotionalProfileId: user.profileId,
				grantedAt: Date.now(),
				productId: retired,
				source: "webhook",
				transactionId: "txn_old",
			});
		});
		expect(await credits(user)).toMatchObject({ purchased: 600 });
		await refund(user, "evt_r1", "txn_old", { productId: retired });
		expect(await credits(user)).toMatchObject({ purchased: 0 });
	});

	it("takes nothing from an account already deleted, and still records it", async () => {
		const user = await asNewUser();
		await buy(user, "txn_1");
		await user.root.run((ctx) =>
			ctx.db.delete("emotional_profiles", user.profileId)
		);
		expect((await refund(user, "evt_r1", "txn_1")).status).toBe(200);
		expect(await refundsOf(user, "txn_1")).toEqual([
			expect.objectContaining({ requested: 240, takenBack: 0 }),
		]);
	});

	it("ignores a sandbox refund unless the flag allows sandbox here", async () => {
		const user = await asNewUser();
		await buy(user, "txn_1");
		const sandbox = (id: string) =>
			postPack(
				user,
				refundEvent({
					appUserId: user.profileId,
					environment: "SANDBOX",
					id,
					productId: PACK,
					transactionId: "txn_1",
				})
			);
		await sandbox("evt_r1");
		expect(await credits(user)).toMatchObject({ purchased: 240 });
		vi.stubEnv("REVENUECAT_PACKS_ALLOW_SANDBOX", "true");
		await sandbox("evt_r2");
		expect(await credits(user)).toMatchObject({ purchased: 0 });
	});

	it("rejects a refund without the webhook's Authorization header", async () => {
		const user = await asNewUser();
		await buy(user, "txn_1");
		const res = await postPack(
			user,
			refundEvent({
				appUserId: user.profileId,
				id: "evt_r1",
				productId: PACK,
				transactionId: "txn_1",
			}),
			null
		);
		expect(res.status).toBe(401);
		expect(await credits(user)).toMatchObject({ purchased: 240 });
	});
});

describe("the repeated-refund flag (#969)", () => {
	const flaggedAt = async (user: SeededUser) =>
		(
			await user.root.run((ctx) =>
				ctx.db.get("emotional_profiles", user.profileId)
			)
		)?.creditPackRefundsFlaggedAt;
	const flagged = (user: SeededUser) =>
		user.root.run(async (ctx) =>
			(
				await ctx.db
					.query("emotional_profiles")
					.withIndex("by_creditPackRefundsFlaggedAt", (q) =>
						q.gte("creditPackRefundsFlaggedAt", 0)
					)
					.collect()
			).map((p) => p._id)
		);

	it("isn't set by one refund, nor by its redelivery", async () => {
		const user = await asNewUser();
		await buy(user, "txn_1");
		await refund(user, "evt_r1", "txn_1");
		await refund(user, "evt_r1", "txn_1");
		await refund(user, "evt_r2", "txn_1");
		expect(await flaggedAt(user)).toBeUndefined();
		expect(await flagged(user)).toEqual([]);
	});

	it("is set by a second refunded pack, and blocks nothing", async () => {
		const user = await asNewUser();
		const other = await asNewUser(2, user.root);
		await buy(other, "txn_o");
		await buy(user, "txn_1");
		await buy(user, "txn_2");
		await refund(user, "evt_r1", "txn_1");
		await refund(user, "evt_r2", "txn_2");

		expect(await flaggedAt(user)).toBe(Date.now());
		expect(await flagged(user)).toEqual([user.profileId]);
		// Still buys and is granted.
		await buy(user, "txn_3");
		expect(await credits(user)).toMatchObject({ purchased: 240 });
	});

	it("counts their own packs past any number of refunded gifts they claimed", async () => {
		const user = await asNewUser();
		// Rows of gifts they claimed name them, but were never theirs to refund.
		await user.root.run(async (ctx) => {
			const giftId = await ctx.db.insert("gifts", {
				code: "GIFTROWS",
				createdAt: Date.now(),
				credits: 240,
				kind: "credits",
				productId: "xolace_gift_credits_240",
				source: "webhook",
				status: "claimed",
				transactionId: "txn_gift",
			});
			for (let i = 0; i < 120; i++) {
				await ctx.db.insert("credit_pack_refunds", {
					emotionalProfileId: user.profileId,
					eventId: `evt_gift_${i}`,
					giftId,
					productId: "xolace_gift_credits_240",
					refundedAt: Date.now(),
					requested: 0,
					takenBack: 0,
					transactionId: `txn_gift_${i}`,
				});
			}
		});
		await buy(user, "txn_1");
		await buy(user, "txn_2");
		await refund(user, "evt_r1", "txn_1");
		expect(await flaggedAt(user)).toBeUndefined();
		await refund(user, "evt_r2", "txn_2");
		expect(await flaggedAt(user)).toBe(Date.now());
	});

	it("doesn't count a refund of a pack never granted", async () => {
		const user = await asNewUser();
		await buy(user, "txn_1");
		await refund(user, "evt_r0", "txn_never");
		await refund(user, "evt_r1", "txn_1");
		expect(await flaggedAt(user)).toBeUndefined();
	});

	it("logs an error for a pack refund that matches no grant, and only then", async () => {
		const logged = vi.spyOn(console, "error").mockImplementation(() => null);
		const user = await asNewUser();
		await buy(user, "txn_1");
		await refund(user, "evt_r1", "txn_1");
		expect(logged).not.toHaveBeenCalled();

		await refund(user, "evt_r0", "txn_never");
		expect(logged).toHaveBeenCalledTimes(1);
		expect(logged.mock.calls[0]?.[0]).toContain("txn_never");
		logged.mockRestore();
	});
});

describe("transfers move no credits (#969)", () => {
	it("ignores a TRANSFER event", async () => {
		const user = await asNewUser();
		const other = await asNewUser(2, user.root);
		await buy(user, "txn_1");
		const res = await postPack(
			user,
			transferEvent({ from: user.profileId, id: "evt_t1", to: other.profileId })
		);
		expect(res.status).toBe(200);
		expect(await credits(user)).toMatchObject({ purchased: 240 });
		expect(await credits(other)).toMatchObject({ purchased: 0 });
	});

	it("never grants a pack already granted, once RevenueCat lists it for another customer", async () => {
		const user = await asNewUser();
		const other = await asNewUser(2, user.root);
		await buy(user, "txn_1");
		// The same store account signs into another Xolace account: RevenueCat
		// now lists the purchase for that customer.
		rc.buy(other.profileId, { productId: PACK, transactionId: "txn_1" });

		expect(await other.t.action(api.credits.packs.claim, {})).toEqual({
			credits: 0,
		});
		const redelivered = packEvent({
			appUserId: other.profileId,
			id: "evt_moved",
			productId: PACK,
			transactionId: "txn_1",
		});
		expect((await postPack(other, redelivered)).status).toBe(200);
		expect(await credits(other)).toMatchObject({ purchased: 0 });
		expect(await credits(user)).toMatchObject({ purchased: 240 });
	});

	it("takes a refund back from whoever was granted, not whoever the event names", async () => {
		const user = await asNewUser();
		const other = await asNewUser(2, user.root);
		await buy(user, "txn_1");
		await buy(other, "txn_o");
		await refund(user, "evt_r1", "txn_1", { appUserId: other.profileId });
		expect(await credits(user)).toMatchObject({ purchased: 0 });
		expect(await credits(other)).toMatchObject({ purchased: 240 });
	});
});
