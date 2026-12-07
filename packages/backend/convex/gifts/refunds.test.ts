// @vitest-environment edge-runtime
/**
 * Store refunds of credit gifts (#1030), through RevenueCat's pack webhook
 * (a CANCELLATION of the gift's transaction), with RevenueCat's REST API
 * stubbed and the real rate limiter. Failure modes: a refunded gift's code
 * can still be claimed, previewed or shown as claimable; a refund after the
 * claim takes nothing back, or more than is left, or allotted credits; a
 * talk in progress keeps what it held; a refund seen before the gift was
 * recorded lets it be recorded later; a redelivery takes back twice; the
 * giver's refunds escape the repeated-refund flag, or the claimer is
 * flagged for a refund they never asked for; a Plus-month gift's refund
 * changes anything before #1031.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import rateLimiterSchema from "../../node_modules/@convex-dev/rate-limiter/src/component/schema";
import { api, internal } from "../_generated/api";
import { grantGoodwill } from "../credits/credits";
import {
	packEvent,
	postPack,
	refundEvent,
	stubRevenueCat,
} from "../credits/packs.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";

const mocks = vi.hoisted(() => () => import("../test/mocks.helpers"));
vi.mock("../lib/aggregates", async () => (await mocks()).aggregatesMock());
vi.mock("../posthog", async () => (await mocks()).posthogMock());
vi.mock("../rag", async () => (await mocks()).ragMock());
vi.mock("../revenuecat", async () => (await mocks()).revenuecatMock(false));

const rateLimiterModules = import.meta.glob(
	"../../node_modules/@convex-dev/rate-limiter/src/component/**/*.ts"
);

const GIFT = "xolace_gift_credits_240";
const BIG_GIFT = "xolace_gift_credits_1200";
const PLUS_GIFT = "xolace_gift_plus_month";
const PACK = "xolace_credits_240";
let rc: ReturnType<typeof stubRevenueCat>;

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(Date.UTC(2026, 11, 7, 12));
	vi.stubEnv("ELEVENLABS_AGENTS_API_KEY", "key");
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

/** The giver buys a gift as `transactionId`; resolves to its code. */
async function buyGift(
	giver: SeededUser,
	transactionId: string,
	productId = GIFT
) {
	rc.buy(giver.profileId, { productId, transactionId });
	await giver.t.action(api.gifts.give.recordPurchases, {});
	const gift = (await giver.t.query(api.gifts.give.given, {}))[0];
	if (!gift) {
		throw new Error("the gift should be recorded");
	}
	return gift.code;
}

/** The store refunds the giver's `transactionId`, as RevenueCat tells the pack webhook. */
async function refund(
	giver: SeededUser,
	id: string,
	transactionId: string,
	productId = GIFT
) {
	const res = await postPack(
		giver,
		refundEvent({ appUserId: giver.profileId, id, productId, transactionId })
	);
	expect(res.status).toBe(200);
}

const claim = (user: SeededUser, code: string) =>
	user.t.mutation(api.gifts.claim.claim, { code });
const preview = (user: SeededUser, code: string) =>
	user.t.mutation(api.gifts.claim.preview, { code });
/** What the website's gift page is told about the code. */
const lookup = (user: SeededUser, code: string) =>
	user.root.mutation(internal.gifts.lookup.byCode, {
		code,
		visitor: "visitor",
	});
const credits = async (user: SeededUser) => {
	const { allotted, purchased } = await user.t.query(api.credits.balance.mine, {
		now: Date.now(),
	});
	return { allotted, purchased };
};

const CANCELLED = { code: "gift_cancelled", ok: false };

describe("a gift refunded before it's claimed (#1030)", () => {
	it("can't be claimed or previewed, and its page says so", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver, "txn_1");

		await refund(giver, "evt_r1", "txn_1");
		expect(await preview(recipient, code)).toEqual(CANCELLED);
		expect(await claim(recipient, code)).toEqual(CANCELLED);
		expect(await lookup(giver, code)).toEqual({
			gift: { claimable: false, credits: 240, kind: "credits" },
			ok: true,
		});
		expect(await credits(recipient)).toMatchObject({ purchased: 0 });
		expect(await credits(giver)).toMatchObject({ purchased: 0 });
	});
});

describe("a gift refunded after it's claimed (#1030)", () => {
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

	it("takes its credits back from the recipient, and stays claimed for the giver", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver, "txn_1");
		await claim(recipient, code);
		expect(await credits(recipient)).toEqual({ allotted: 300, purchased: 240 });

		await refund(giver, "evt_r1", "txn_1");
		expect(await credits(recipient)).toEqual({ allotted: 300, purchased: 0 });
		expect(await giver.t.query(api.gifts.give.given, {})).toEqual([
			expect.objectContaining({ claimed: true, code }),
		]);
		expect(await lookup(giver, code)).toMatchObject({
			gift: { claimable: false },
		});
	});

	it("takes only what is left unspent, never allotted credits or below zero", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver, "txn_1", BIG_GIFT);
		await claim(recipient, code); // 300 allotted + 1200 purchased
		await settle(recipient, await startTalk(recipient), 700); // 300 + 400 spent
		expect(await credits(recipient)).toEqual({ allotted: 0, purchased: 800 });

		await refund(giver, "evt_r1", "txn_1", BIG_GIFT);
		expect(await credits(recipient)).toEqual({ allotted: 0, purchased: 0 });
	});

	it("takes what a talk in progress held once it gives it back", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const code = await buyGift(giver, "txn_1", BIG_GIFT);
		await claim(recipient, code);
		const opening = await startTalk(recipient); // holds 300 + 600 purchased
		expect(await credits(recipient)).toMatchObject({ purchased: 600 });

		await refund(giver, "evt_r1", "txn_1", BIG_GIFT);
		expect(await credits(recipient)).toMatchObject({ purchased: 0 });

		await settle(recipient, opening, 400); // 300 allotted + 100 purchased used
		// The 500 the talk gave back go too: only the 100 it used were spent.
		expect(await credits(recipient)).toEqual({ allotted: 0, purchased: 0 });
		// Nothing more is owed: credits that came later stay.
		await recipient.root.run((ctx) =>
			grantGoodwill(ctx, {
				credits: 600,
				grantId: "grant_later",
				profileId: recipient.profileId,
			})
		);
		const later = await startTalk(recipient);
		await settle(recipient, later, 0);
		expect(await credits(recipient)).toMatchObject({ purchased: 600 });
	});
});

describe("a gift refunded before it was recorded (#1030)", () => {
	it("is never recorded, by the app or a late webhook, while RevenueCat still lists it", async () => {
		const { giver } = await giverAndRecipient();
		rc.buy(giver.profileId, { productId: GIFT, transactionId: "txn_1" });
		await refund(giver, "evt_r1", "txn_1");

		expect(await giver.t.action(api.gifts.give.recordPurchases, {})).toEqual({
			recorded: 0,
		});
		const late = packEvent({
			appUserId: giver.profileId,
			id: "evt_1",
			productId: GIFT,
			transactionId: "txn_1",
		});
		expect((await postPack(giver, late)).status).toBe(200);
		expect(await giver.t.query(api.gifts.give.given, {})).toEqual([]);
		expect(await credits(giver)).toMatchObject({ purchased: 0 });
	});
});

describe("a gift's refund taken back exactly once (#1030)", () => {
	it("takes nothing more on a redelivery or a new event for the same transaction", async () => {
		const { giver, recipient } = await giverAndRecipient();
		await recipient.root.run((ctx) =>
			grantGoodwill(ctx, {
				credits: 600,
				grantId: "grant_1",
				profileId: recipient.profileId,
			})
		);
		const code = await buyGift(giver, "txn_1");
		await claim(recipient, code);
		expect(await credits(recipient)).toMatchObject({ purchased: 840 });

		await refund(giver, "evt_r1", "txn_1");
		await refund(giver, "evt_r1", "txn_1");
		await refund(giver, "evt_r2", "txn_1");
		expect(await credits(recipient)).toMatchObject({ purchased: 600 });
	});
});

describe("gift refunds and the repeated-refund flag (#1030)", () => {
	const flaggedAt = async (user: SeededUser) =>
		(
			await user.root.run((ctx) =>
				ctx.db.get("emotional_profiles", user.profileId)
			)
		)?.creditPackRefundsFlaggedAt;

	/** The giver buys a credit pack for themself, through the webhook. */
	async function buyPack(user: SeededUser, transactionId: string) {
		rc.buy(user.profileId, { productId: PACK, transactionId });
		const res = await postPack(
			user,
			packEvent({
				appUserId: user.profileId,
				id: `evt_buy_${transactionId}`,
				productId: PACK,
				transactionId,
			})
		);
		expect(res.status).toBe(200);
	}

	it("isn't set by one gift refund", async () => {
		const { giver } = await giverAndRecipient();
		await buyGift(giver, "txn_1");
		await refund(giver, "evt_r1", "txn_1");
		expect(await flaggedAt(giver)).toBeUndefined();
	});

	it("is set on the giver by a refunded gift and a refunded pack", async () => {
		const { giver } = await giverAndRecipient();
		await buyPack(giver, "txn_pack");
		await buyGift(giver, "txn_gift");
		await refund(giver, "evt_r1", "txn_pack", PACK);
		expect(await flaggedAt(giver)).toBeUndefined();

		await refund(giver, "evt_r2", "txn_gift");
		expect(await flaggedAt(giver)).toBe(Date.now());
	});

	it("is set on the giver by two refunded gifts, and never on the recipient they took credits from", async () => {
		const { giver, recipient } = await giverAndRecipient();
		const first = await buyGift(giver, "txn_1");
		const second = await buyGift(giver, "txn_2");
		await claim(recipient, first);
		await claim(recipient, second);
		await refund(giver, "evt_r1", "txn_1");
		await refund(giver, "evt_r2", "txn_2");

		expect(await flaggedAt(giver)).toBe(Date.now());
		expect(await flaggedAt(recipient)).toBeUndefined();
	});
});

describe("a Plus-month gift's refund, until #1031", () => {
	it("changes nothing: the gift stays claimable and the giver unflagged", async () => {
		const { giver } = await giverAndRecipient();
		const code = await buyGift(giver, "txn_1", PLUS_GIFT);
		const other = await buyGift(giver, "txn_2", PLUS_GIFT);
		await refund(giver, "evt_r1", "txn_1", PLUS_GIFT);
		await refund(giver, "evt_r2", "txn_2", PLUS_GIFT);

		for (const c of [code, other]) {
			expect(await lookup(giver, c)).toMatchObject({
				gift: { claimable: true, kind: "plus_month" },
			});
		}
		expect(
			(
				await giver.root.run((ctx) =>
					ctx.db.get("emotional_profiles", giver.profileId)
				)
			)?.creditPackRefundsFlaggedAt
		).toBeUndefined();
	});
});

describe("a gift whose claimer's account is gone (#1030)", () => {
	it("takes nothing, and still counts toward the giver's flag", async () => {
		const { giver, recipient } = await giverAndRecipient();
		await buyGift(giver, "txn_1");
		const claimed = await buyGift(giver, "txn_2");
		await claim(recipient, claimed);
		await recipient.root.run((ctx) =>
			ctx.db.delete("emotional_profiles", recipient.profileId)
		);

		await refund(giver, "evt_r1", "txn_1");
		await refund(giver, "evt_r2", "txn_2");
		expect(
			(
				await giver.root.run((ctx) =>
					ctx.db.get("emotional_profiles", giver.profileId)
				)
			)?.creditPackRefundsFlaggedAt
		).toBe(Date.now());
	});
});
