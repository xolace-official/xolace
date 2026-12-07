// @vitest-environment edge-runtime
/**
 * Admin's gift tools (#1034): look a gift up by its code, list a profile's
 * gifts given and received, cancel an unclaimed gift. Gifts are bought and
 * claimed through the functions the app calls, with RevenueCat stubbed.
 * Failure modes: a non-admin gets in; staff read the giver's name or note;
 * a cancelled gift can still be claimed; a claimed, refunded or held gift
 * is cancelled out from under its claimer; cancelling moves credits or
 * leaves no record of who did it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import rateLimiterSchema from "../../node_modules/@convex-dev/rate-limiter/src/component/schema";
import { api } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	postPack,
	refundEvent,
	stubRevenueCat,
} from "../credits/packs.helpers";
import {
	asAdmin,
	asNewUser,
	makeIdentity,
	type SeededUser,
} from "../test/harness.helpers";

const mocks = vi.hoisted(() => () => import("../test/mocks.helpers"));
vi.mock("../lib/aggregates", async () => (await mocks()).aggregatesMock());
vi.mock("../posthog", async () => (await mocks()).posthogMock());
vi.mock("../rag", async () => (await mocks()).ragMock());
vi.mock("../revenuecat", async () => (await mocks()).revenuecatMock(false));

const rateLimiterModules = import.meta.glob(
	"../../node_modules/@convex-dev/rate-limiter/src/component/**/*.ts"
);

const DEC_7 = Date.UTC(2026, 11, 7, 12);
const ADMIN = 9;
const CREDIT_GIFT = "xolace_gift_credits_240";
const PLUS_GIFT = "xolace_gift_plus_month";
const FORBIDDEN = /forbidden|Admin role required/;
/** `ofProfile` lists this many of each, newest first. */
const LIST_LIMIT = 50;

let rc: ReturnType<typeof stubRevenueCat>;

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(DEC_7);
	rc = stubRevenueCat();
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

/** A giver and a recipient on one backend, with the rate limiter mounted. */
async function giverAndRecipient() {
	const giver = await asNewUser();
	giver.root.registerComponent(
		"rateLimiter",
		rateLimiterSchema,
		rateLimiterModules
	);
	const recipient = await asNewUser(2, giver.root);
	return { giver, recipient };
}

/** The giver buys a gift; resolves to its code. */
async function buyGift(
	giver: SeededUser,
	transactionId = "txn_1",
	productId = CREDIT_GIFT
) {
	rc.buy(giver.profileId, { productId, transactionId });
	await giver.t.action(api.gifts.give.recordPurchases, {});
	const [gift] = await giver.t.query(api.gifts.give.given, {});
	if (!gift) {
		throw new Error("the gift should be recorded");
	}
	return gift.code;
}

const admin = (user: SeededUser) => asAdmin(ADMIN, user.root);
const byCode = (user: SeededUser, code: string) =>
	admin(user).query(api.admin.gifts.byCode, { code });
const ofProfile = (user: SeededUser, profileId: Id<"emotional_profiles">) =>
	admin(user).query(api.admin.gifts.ofProfile, { profileId });
const cancel = async (user: SeededUser, code: string) => {
	const gift = await byCode(user, code);
	if (!gift) {
		throw new Error("no gift with that code");
	}
	return admin(user).mutation(api.admin.gifts.cancel, { giftId: gift._id });
};
const claim = (user: SeededUser, code: string) =>
	user.t.mutation(api.gifts.claim.claim, { code });
const purchased = async (user: SeededUser) =>
	(await user.t.query(api.credits.balance.mine, { now: Date.now() })).purchased;

/** Sets fields on the gift with this code, as the code that owns them would. */
const patchGift = (
	user: SeededUser,
	code: string,
	fields: Partial<Doc<"gifts">>
) =>
	user.root.run(async (ctx) => {
		const gift = await ctx.db
			.query("gifts")
			.withIndex("by_code", (q) => q.eq("code", code))
			.unique();
		if (gift) {
			await ctx.db.patch("gifts", gift._id, fields);
		}
	});

/** The giver signs it, as `gifts/sign.ts` would once the note passed. */
const sign = (user: SeededUser, code: string) =>
	patchGift(user, code, { name: "Ama", note: "For the hard weeks" });

describe("byCode", () => {
	it("finds a gift however the code is typed, with its facts", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver);
		vi.setSystemTime(DEC_7 + 60_000);
		await claim(recipient, code);

		const typed = code.toLowerCase().replace("-", " ");
		expect(await byCode(giver, typed)).toEqual({
			_id: expect.any(String),
			claimedAt: DEC_7 + 60_000,
			claimerProfileId: recipient.profileId,
			code,
			createdAt: DEC_7,
			credits: 240,
			giverProfileId: giver.profileId,
			kind: "credits",
			noted: false,
			productId: CREDIT_GIFT,
			signed: false,
			source: "app",
			status: "claimed",
			transactionId: "txn_1",
		});
	});

	it("says whether the giver signed it, never what they wrote", async () => {
		const { giver } = await giverAndRecipient();
		const code = await buyGift(giver);
		await sign(giver, code);

		const gift = await byCode(giver, code);

		expect(gift).toMatchObject({ noted: true, signed: true });
		expect(JSON.stringify(gift)).not.toMatch(/Ama|hard weeks/);
	});

	it("shows a Plus month's grant state while it's held for its claimer", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver, "txn_plus", PLUS_GIFT);
		await claim(recipient, code);

		expect(await byCode(giver, code)).toMatchObject({
			claimerProfileId: recipient.profileId,
			kind: "plus_month",
			plusGrant: { state: "trying" },
			status: "unclaimed",
		});
	});

	it("is null for an unknown code or one that can't be a code", async () => {
		const { giver } = await giverAndRecipient();

		expect(await byCode(giver, "K7QX-29PM")).toBeNull();
		expect(await byCode(giver, "nope")).toBeNull();
	});
});

describe("ofProfile", () => {
	it("lists the gifts a profile gave and received, newest first", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const first = await buyGift(giver, "txn_1");
		vi.setSystemTime(DEC_7 + 1000);
		const second = await buyGift(giver, "txn_2");
		await claim(recipient, first);

		const given = await ofProfile(giver, giver.profileId);
		const received = await ofProfile(giver, recipient.profileId);

		expect(given.given.map((g) => g.code)).toEqual([second, first]);
		expect(given.received).toEqual([]);
		expect(received.given).toEqual([]);
		expect(received.received.map((g) => g.code)).toEqual([first]);
		expect(given.moreGiven).toBe(false);
	});

	it("caps each list at 50 and says there are more", async () => {
		const { giver } = await giverAndRecipient();
		// Buying is rate-limited, so the rows go in as recording writes them.
		await giver.root.run(async (ctx) => {
			for (const i of Array.from({ length: LIST_LIMIT + 1 }, (_, n) => n)) {
				await ctx.db.insert("gifts", {
					code: `AAAA-${String(i).padStart(4, "A")}`,
					createdAt: DEC_7 + i,
					credits: 240,
					giverProfileId: giver.profileId,
					kind: "credits",
					productId: CREDIT_GIFT,
					source: "app",
					status: "unclaimed",
					transactionId: `txn_${i}`,
				});
			}
		});

		const { given, moreGiven } = await ofProfile(giver, giver.profileId);

		expect(given).toHaveLength(LIST_LIMIT);
		expect(given[0]?.transactionId).toBe(`txn_${LIST_LIMIT}`);
		expect(moreGiven).toBe(true);
	});
});

describe("a claimed gift the store refunded (#1030)", () => {
	it("shows its refund, and the claimer's refunded packs say it was a gift", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver);
		await claim(recipient, code);
		vi.setSystemTime(DEC_7 + 60_000);

		const res = await postPack(
			giver,
			refundEvent({
				appUserId: giver.profileId,
				id: "evt_refund",
				productId: CREDIT_GIFT,
				transactionId: "txn_1",
			})
		);
		expect(res.status).toBe(200);

		const gift = await byCode(giver, code);
		expect(gift).toMatchObject({
			refundedAt: DEC_7 + 60_000,
			status: "claimed",
		});
		const credits = await admin(giver).query(api.admin.credits.userCredits, {
			lookup: recipient.profileId,
			now: Date.now(),
		});
		expect(credits?.packRefunds).toEqual([
			expect.objectContaining({ giftId: gift?._id, transactionId: "txn_1" }),
		]);
	});
});

describe("cancel", () => {
	it("cancels an unclaimed gift, so it can't be claimed, and says who did it", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver);

		expect(await cancel(giver, code)).toEqual({ already: false });

		expect(await claim(recipient, code)).toEqual({
			code: "gift_cancelled",
			ok: false,
		});
		expect(await byCode(giver, code)).toMatchObject({
			cancelledAt: DEC_7,
			cancelledBy: makeIdentity(ADMIN).subject,
			status: "cancelled",
		});
	});

	it("is not a refund: no credits move to the giver or anyone", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver);

		await cancel(giver, code);

		expect(await purchased(giver)).toBe(0);
		expect(await purchased(recipient)).toBe(0);
		expect(await byCode(giver, code)).not.toHaveProperty("refundedAt");
	});

	it("does nothing more for a gift already cancelled", async () => {
		const { giver } = await giverAndRecipient();
		const code = await buyGift(giver);
		await cancel(giver, code);
		vi.setSystemTime(DEC_7 + 60_000);

		expect(await cancel(giver, code)).toEqual({ already: true });
		expect(await byCode(giver, code)).toMatchObject({ cancelledAt: DEC_7 });
	});

	it("refuses a claimed gift, which stays claimed with its credits", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver);
		await claim(recipient, code);

		await expect(cancel(giver, code)).rejects.toThrow(/claimed/i);

		expect(await byCode(giver, code)).toMatchObject({ status: "claimed" });
		expect(await purchased(recipient)).toBe(240);
	});

	it("refuses a refunded gift", async () => {
		const { giver } = await giverAndRecipient();
		const code = await buyGift(giver);
		await patchGift(giver, code, { refundedAt: DEC_7, status: "refunded" });

		await expect(cancel(giver, code)).rejects.toThrow(/refunded/i);
		expect(await byCode(giver, code)).toMatchObject({ status: "refunded" });
	});

	it("refuses a Plus month held for its claimer while its grant is tried", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver, "txn_plus", PLUS_GIFT);
		await claim(recipient, code);

		await expect(cancel(giver, code)).rejects.toThrow(/held/i);

		expect(await byCode(giver, code)).toMatchObject({
			claimerProfileId: recipient.profileId,
			plusGrant: { state: "trying" },
			status: "unclaimed",
		});
	});
});

describe("non-admins", () => {
	it("are refused by every admin gift function", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver);
		const gift = await byCode(giver, code);
		if (!gift) {
			throw new Error("the gift should be found");
		}

		for (const caller of [recipient.t, giver.root]) {
			await expect(
				caller.query(api.admin.gifts.byCode, { code })
			).rejects.toThrow();
			await expect(
				caller.query(api.admin.gifts.ofProfile, {
					profileId: giver.profileId,
				})
			).rejects.toThrow();
			await expect(
				caller.mutation(api.admin.gifts.cancel, { giftId: gift._id })
			).rejects.toThrow();
		}
		await expect(
			recipient.t.mutation(api.admin.gifts.cancel, { giftId: gift._id })
		).rejects.toThrow(FORBIDDEN);
		expect(await claim(recipient, code)).toMatchObject({ ok: true });
	});
});
