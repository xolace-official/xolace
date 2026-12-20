// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import rateLimiterSchema from "../../node_modules/@convex-dev/rate-limiter/src/component/schema";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import {
	postPack,
	refundEvent,
	stubRevenueCat,
} from "../credits/packs.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";

const mocks = vi.hoisted(() => () => import("../test/mocks.helpers"));
vi.mock("../lib/aggregates", async () => (await mocks()).aggregatesMock());
vi.mock("../posthog", async () => (await mocks()).posthogMock());
vi.mock("../rag", async () => (await mocks()).ragMock());
const plus = vi.hoisted(() => ({ holders: new Set<string>() }));
vi.mock("../revenuecat", () => ({
	revenuecat: {
		hasEntitlement: async (
			_ctx: unknown,
			{ appUserId }: { appUserId: string }
		) => plus.holders.has(appUserId),
		registerRoutes: () => undefined,
	},
}));
vi.mock("../lib/pushNotifications", async (orig) => ({
	...(await orig<typeof import("../lib/pushNotifications")>()),
	profilePushDevices: async () => [],
	pushNotifications: { removeToken: async () => null },
}));

const rateLimiterModules = import.meta.glob(
	"../../node_modules/@convex-dev/rate-limiter/src/component/**/*.ts"
);

const PLUS_MONTH = "xolace_gift_plus_month";
const CREDIT_GIFT = "xolace_gift_credits_240";
const NOW = Date.UTC(2026, 11, 7, 12);
const HOUR_MS = 60 * 60 * 1000;
const SIGNATURE = { name: "Kofi", note: "For the hard weeks" };
const ALREADY_CLAIMED = { code: "gift_already_claimed", ok: false };
let rc: ReturnType<typeof stubRevenueCat>;

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
	vi.stubEnv("ELEVENLABS_AGENTS_API_KEY", "key");
	rc = stubRevenueCat();
	plus.holders.clear();
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
});

async function threeUsers() {
	const giver = await asNewUser();
	giver.root.registerComponent(
		"rateLimiter",
		rateLimiterSchema,
		rateLimiterModules
	);
	const recipient = await asNewUser(2, giver.root);
	const other = await asNewUser(3, giver.root);
	return { giver, other, recipient };
}

async function buyGift(
	giver: SeededUser,
	transactionId: string,
	productId = PLUS_MONTH
) {
	rc.buy(giver.profileId, { productId, transactionId });
	await giver.t.action(api.gifts.give.recordPurchases, {});
	const gift = await giver.root.run((ctx) =>
		ctx.db
			.query("gifts")
			.withIndex("by_transactionId", (q) =>
				q.eq("transactionId", transactionId)
			)
			.unique()
	);
	if (!gift) {
		throw new Error("the gift should be recorded");
	}
	return { code: gift.code, id: gift._id };
}

const signGift = (giver: SeededUser, giftId: Id<"gifts">) =>
	giver.root.run((ctx) => ctx.db.patch("gifts", giftId, SIGNATURE));

async function refund(
	giver: SeededUser,
	id: string,
	transactionId: string,
	productId = PLUS_MONTH
) {
	const res = await postPack(
		giver,
		refundEvent({ appUserId: giver.profileId, id, productId, transactionId })
	);
	expect(res.status).toBe(200);
}

async function deleteAccount(user: SeededUser) {
	await user.root.run((ctx) =>
		ctx.db.patch("users", user.userId, { accountStatus: "purging" })
	);
	await user.root.mutation(internal.jobs.accountDeletion.purgeUser, {
		userId: user.userId,
	});
}

const wipe = (user: SeededUser) =>
	user.root.mutation(internal.jobs.dataWipe.wipe, {
		emotionalProfileId: user.profileId,
	});

const claim = (user: SeededUser, code: string) =>
	user.t.mutation(api.gifts.claim.claim, { code });
const preview = (user: SeededUser, code: string) =>
	user.t.mutation(api.gifts.claim.preview, { code });
const plusMonth = (user: SeededUser, code: string) =>
	user.t.query(api.gifts.claim.plusMonth, { code });
const waiting = (user: SeededUser) =>
	user.t.query(api.gifts.plusMonth.waiting, {});
const lookup = async (user: SeededUser, code: string) =>
	await user.root.mutation(internal.gifts.lookup.byCode, {
		code,
		visitor: "visitor",
	});
const runAll = (user: SeededUser) =>
	user.root.finishAllScheduledFunctions(vi.runAllTimers);
async function runDue(user: SeededUser) {
	vi.advanceTimersByTime(1);
	await user.root.finishInProgressScheduledFunctions();
}
const sweep = (user: SeededUser) =>
	user.root.mutation(internal.gifts.plusMonth.sweepWaiting, {});
const giftOf = (user: SeededUser, giftId: Id<"gifts">) =>
	user.root.run((ctx) => ctx.db.get("gifts", giftId));
const queued = (user: SeededUser) =>
	user.root.run((ctx) =>
		ctx.db
			.query("gifts")
			.withIndex("by_plusGrantState", (q) => q.eq("plusGrant.state", "waiting"))
			.collect()
	);
const refundRows = (user: SeededUser) =>
	user.root.run((ctx) => ctx.db.query("credit_pack_refunds").collect());
const purchased = async (user: SeededUser) =>
	(await user.t.query(api.credits.balance.mine, { now: Date.now() })).purchased;

describe("a giver's account deletion (#1033)", () => {
	it("leaves their unclaimed gift claimable, with no name or note anywhere", async () => {
		const { giver, recipient } = await threeUsers();
		const gift = await buyGift(giver, "txn_1", CREDIT_GIFT);
		await signGift(giver, gift.id);

		await deleteAccount(giver);

		const shown = { credits: 240, kind: "credits" };
		expect(await lookup(recipient, gift.code)).toStrictEqual({
			gift: { ...shown, claimable: true },
			ok: true,
		});
		expect(await preview(recipient, gift.code)).toStrictEqual({
			claimed: false,
			gift: shown,
			ok: true,
		});
		expect(await claim(recipient, gift.code)).toStrictEqual({
			claimed: true,
			gift: shown,
			ok: true,
		});
		expect(await purchased(recipient)).toBe(240);
	});

	it("leaves a Plus month claimable, and it starts", async () => {
		const { giver, recipient } = await threeUsers();
		const gift = await buyGift(giver, "txn_1");
		await signGift(giver, gift.id);

		await deleteAccount(giver);
		await claim(recipient, gift.code);
		await runAll(recipient);

		expect(await plusMonth(recipient, gift.code)).toBe("started");
		expect(rc.grants).toHaveLength(1);
		expect(await lookup(recipient, gift.code)).toStrictEqual({
			gift: { claimable: false, kind: "plus_month" },
			ok: true,
		});
	});

	it("still applies a refund that comes later: logged once, the code stops working", async () => {
		const { giver, recipient } = await threeUsers();
		const gift = await buyGift(giver, "txn_1", CREDIT_GIFT);
		await deleteAccount(giver);

		await refund(giver, "evt_r1", "txn_1", CREDIT_GIFT);
		await refund(giver, "evt_r1", "txn_1", CREDIT_GIFT);

		expect(await refundRows(giver)).toHaveLength(1);
		expect(await claim(recipient, gift.code)).toEqual({
			code: "gift_cancelled",
			ok: false,
		});
	});
});

describe("a recipient's account deletion: waiting months (#1033)", () => {
	it("takes their waiting months out of the queue; someone else's stay and start", async () => {
		const { giver, other, recipient } = await threeUsers();
		const mine = [await buyGift(giver, "txn_1"), await buyGift(giver, "txn_2")];
		const theirs = await buyGift(giver, "txn_3");
		plus.holders.add(recipient.profileId);
		plus.holders.add(other.profileId);
		for (const gift of mine) {
			await claim(recipient, gift.code);
		}
		vi.setSystemTime(NOW + HOUR_MS);
		await claim(other, theirs.code);

		await deleteAccount(recipient);

		expect((await queued(other)).map((g) => g._id)).toEqual([theirs.id]);
		for (const gift of mine) {
			expect((await giftOf(other, gift.id))?.plusGrant).toEqual({
				state: "forfeited",
			});
		}
		expect(await waiting(other)).toEqual([{ claimedAt: NOW + HOUR_MS }]);

		plus.holders.delete(other.profileId);
		await sweep(other);
		await runAll(other);
		expect(await plusMonth(other, theirs.code)).toBe("started");
		expect(rc.grantRequests.map((g) => g.customer)).toEqual([other.profileId]);
	});

	it("leaves a forfeited month as it was when it's refunded later: logged once, nothing revoked", async () => {
		const { giver, recipient } = await threeUsers();
		const gift = await buyGift(giver, "txn_1");
		plus.holders.add(recipient.profileId);
		await claim(recipient, gift.code);
		await deleteAccount(recipient);

		await refund(giver, "evt_r1", "txn_1");
		await refund(giver, "evt_r1", "txn_1");
		await runAll(giver);

		expect(await refundRows(giver)).toHaveLength(1);
		expect(rc.revokes).toEqual([]);
		expect(await giftOf(giver, gift.id)).toMatchObject({
			plusGrant: { state: "forfeited" },
			refundedAt: NOW,
			status: "claimed",
		});
		expect(await giver.t.query(api.gifts.give.given, {})).toEqual([
			expect.objectContaining({ claimed: true, code: gift.code }),
		]);
	});
});

describe("a recipient's account deletion: a month held while it's granted (#1033)", () => {
	it("goes with them: never granted, and no one else can claim it", async () => {
		const { giver, other, recipient } = await threeUsers();
		const gift = await buyGift(giver, "txn_1");
		rc.failGrants(1);
		await claim(recipient, gift.code);
		await runDue(recipient);
		const asked = rc.grantRequests.length;

		await deleteAccount(recipient);
		await runAll(giver);

		expect(rc.grantRequests).toHaveLength(asked);
		expect(rc.grants).toEqual([]);
		const after = await giftOf(giver, gift.id);
		expect(after?.claimerProfileId).toBeUndefined();
		expect(after).toMatchObject({
			plusGrant: { state: "forfeited" },
			status: "claimed",
		});
		expect(await claim(other, gift.code)).toEqual(ALREADY_CLAIMED);
		expect(await lookup(other, gift.code)).toStrictEqual({
			gift: { claimable: false, kind: "plus_month" },
			ok: true,
		});
	});

	it("goes with them after every try failed", async () => {
		const { giver, other, recipient } = await threeUsers();
		const gift = await buyGift(giver, "txn_1");
		rc.failGrants(5);
		await claim(recipient, gift.code);
		await runAll(recipient);
		expect((await giftOf(giver, gift.id))?.plusGrant?.state).toBe("stopped");

		await deleteAccount(recipient);

		expect(await claim(other, gift.code)).toEqual(ALREADY_CLAIMED);
		await runAll(other);
		expect(rc.grants).toEqual([]);
	});

	it("isn't claimed by a grant in flight that lands after the deletion", async () => {
		const { giver, other, recipient } = await threeUsers();
		const gift = await buyGift(giver, "txn_1");
		await claim(recipient, gift.code);
		rc.onNextGrant(() => deleteAccount(recipient));

		await runAll(giver);

		expect(rc.grants.map((g) => g.customer)).toEqual([recipient.profileId]);
		expect(await giftOf(giver, gift.id)).toMatchObject({
			plusGrant: { state: "forfeited" },
		});
		expect(await claim(other, gift.code)).toEqual(ALREADY_CLAIMED);
	});
});

describe("a recipient's account deletion: running and refunded months (#1033)", () => {
	it("revokes nothing for a running month: it runs out on a customer no account holds", async () => {
		const { giver, recipient } = await threeUsers();
		const gift = await buyGift(giver, "txn_1");
		await claim(recipient, gift.code);
		await runAll(recipient);

		await deleteAccount(recipient);
		await refund(giver, "evt_r1", "txn_1");
		await runAll(giver);

		expect(rc.revokes).toEqual([]);
		expect(await refundRows(giver)).toHaveLength(1);
		expect((await giftOf(giver, gift.id))?.plusGrant?.state).toBe("refunded");
	});

	it("lets a revoke under way end cleanly, without asking RevenueCat again", async () => {
		const { giver, recipient } = await threeUsers();
		const gift = await buyGift(giver, "txn_1");
		await claim(recipient, gift.code);
		await runAll(recipient);
		rc.failRevokes(1);
		await refund(giver, "evt_r1", "txn_1");
		await runDue(giver);
		expect(rc.revokes).toHaveLength(1);

		await deleteAccount(recipient);
		await runAll(giver);

		expect(rc.revokes).toHaveLength(1);
		expect((await giftOf(giver, gift.id))?.plusGrant?.state).toBe("refunded");
	});
});

describe("a data wipe (#1033)", () => {
	it("erases the giver's name and note from a gift no one claimed, and the checks they passed; the gift stays claimable", async () => {
		const { giver, recipient } = await threeUsers();
		const gift = await buyGift(giver, "txn_1", CREDIT_GIFT);
		await signGift(giver, gift.id);
		await giver.root.run((ctx) =>
			ctx.db.insert("gift_signature_checks", {
				checkedAt: NOW,
				expiresAt: NOW + HOUR_MS,
				hash: "hash",
				profileId: giver.profileId,
			})
		);

		await wipe(giver);
		await runAll(giver);

		expect(await preview(recipient, gift.code)).toStrictEqual({
			claimed: false,
			gift: { credits: 240, kind: "credits" },
			ok: true,
		});
		expect(
			await giver.root.run((ctx) =>
				ctx.db.query("gift_signature_checks").collect()
			)
		).toEqual([]);
		expect(await giver.t.query(api.gifts.give.given, {})).toEqual([
			expect.objectContaining({ claimed: false, code: gift.code }),
		]);
		expect((await claim(recipient, gift.code)).ok).toBe(true);
	});

	it("leaves the name and note on a gift already claimed, for its recipient", async () => {
		const { giver, recipient } = await threeUsers();
		const gift = await buyGift(giver, "txn_1", CREDIT_GIFT);
		await signGift(giver, gift.id);
		await claim(recipient, gift.code);

		await wipe(giver);
		await runAll(giver);

		expect(await preview(recipient, gift.code)).toStrictEqual({
			claimed: true,
			gift: { credits: 240, kind: "credits", ...SIGNATURE },
			ok: true,
		});
	});

	it("leaves a recipient's claimed credits and waiting months as they were", async () => {
		const { giver, recipient } = await threeUsers();
		const credits = await buyGift(giver, "txn_1", CREDIT_GIFT);
		const month = await buyGift(giver, "txn_2");
		plus.holders.add(recipient.profileId);
		await claim(recipient, credits.code);
		await claim(recipient, month.code);

		await wipe(recipient);
		await runAll(recipient);

		expect(await purchased(recipient)).toBe(240);
		expect(await waiting(recipient)).toEqual([{ claimedAt: NOW }]);
	});
});
