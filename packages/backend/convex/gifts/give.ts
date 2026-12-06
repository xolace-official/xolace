/**
 * Giving a gift (#1024, ADR 0009): a giver buys a gift product in the store,
 * and Xolace records it as a gift the giver owns, with a code to send. It
 * arrives the two ways a credit pack does, and each store transaction is
 * recorded once whichever lands first:
 *
 * - RevenueCat's pack webhook (`credits/packs.packWebhook`), which hands a
 *   gift product to `giftProducts`;
 * - `recordPurchases`, which the app calls right after a gift purchase.
 *
 * Gifts are a product family of `credits/oneTimePurchases.ts`: verified the
 * same way as packs, but recording a gift never credits the giver. Claiming
 * one is #1025.
 */
import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import type { QueryCtx } from "../_generated/server";
import { action, internalMutation, query } from "../_generated/server";
import {
	claimVerifiedPurchases,
	type OneTimeProducts,
	recordPurchaseOnce,
	verifiedPurchaseValidator,
} from "../credits/oneTimePurchases";
import { requireAuth } from "../lib/auth";
import { rateLimiter } from "../lib/rateLimits";
import { ERROR_CODES, GIFT_PRODUCTS, type GiftProduct } from "../lib/shared";
import { giftLink, newGiftCode } from "./code";

/** A fresh code clashing with a gift's is all but impossible; a few tries settle it. */
const CODE_TRIES = 3;
/** The most gifts the giver's list shows, newest first. */
const GIVEN_LIMIT = 100;

/** A catalogue gift's product, or undefined for any other product (a pack's included). */
export const giftOf = (productId: string): GiftProduct | undefined =>
	Object.hasOwn(GIFT_PRODUCTS, productId)
		? GIFT_PRODUCTS[productId]
		: undefined;

const isRecorded = async (ctx: QueryCtx, transactionId: string) =>
	(await ctx.db
		.query("gifts")
		.withIndex("by_transactionId", (q) => q.eq("transactionId", transactionId))
		.first()) !== null;

/**
 * Gifts as a one-time product family, as the webhook and `recordPurchases`
 * use it. Resolves to whether this call recorded the gift. The code is made
 * here, in the action, then recorded by `record`.
 */
export const giftProducts: Pick<
	OneTimeProducts<GiftProduct, boolean>,
	"catalogue" | "onVerified"
> = {
	catalogue: giftOf,
	onVerified: async (ctx, purchase) => {
		for (let tried = 0; tried < CODE_TRIES; tried++) {
			const outcome = await ctx.runMutation(internal.gifts.give.record, {
				...purchase,
				code: newGiftCode(),
			});
			if (outcome !== "code_taken") {
				return outcome === "recorded";
			}
		}
		throw new Error("[gifts] no free gift code");
	},
};

/** The family's recording half, for one purchase's fresh `code`. */
const recordingWith = (
	code: string
): Pick<
	OneTimeProducts<GiftProduct, boolean>,
	"catalogue" | "isRecorded" | "record"
> => ({
	catalogue: giftOf,
	isRecorded,
	record: async (ctx, purchase, product) => {
		await ctx.db.insert("gifts", {
			code,
			createdAt: Date.now(),
			...(product.kind === "credits" && { credits: product.credits }),
			eventId: purchase.eventId,
			giverProfileId: purchase.profileId,
			kind: product.kind,
			productId: purchase.productId,
			source: purchase.source,
			status: "unclaimed",
			transactionId: purchase.transactionId,
		});
	},
});

/**
 * Records a verified gift purchase once per store transaction, as a gift
 * the buyer gives. A transaction recorded already (for anyone), refunded
 * first, not a catalogue gift or whose profile is gone records nothing;
 * "code_taken" when `code` is another gift's, so the caller tries a new one.
 */
export const record = internalMutation({
	args: { ...verifiedPurchaseValidator, code: v.string() },
	handler: async (ctx, { code, ...purchase }) => {
		const taken = await ctx.db
			.query("gifts")
			.withIndex("by_code", (q) => q.eq("code", code))
			.first();
		if (taken) {
			return "code_taken" as const;
		}
		const recorded = await recordPurchaseOnce(
			ctx,
			recordingWith(code),
			purchase
		);
		return recorded ? ("recorded" as const) : ("not_recorded" as const);
	},
	returns: v.union(
		v.literal("recorded"),
		v.literal("not_recorded"),
		v.literal("code_taken")
	),
});

/**
 * Right after a gift purchase in the app: records every verified gift of
 * the caller's own RevenueCat customer not recorded yet, so the code needn't
 * wait on the webhook. Takes no ids: the customer is the caller's profile.
 * Returns how many gifts this call recorded (0 when the webhook got there
 * first); the app finds them in `given`. Rate-limited per person, since
 * each call asks RevenueCat.
 */
export const recordPurchases = action({
	args: {},
	handler: async (ctx): Promise<{ recorded: number }> => {
		const { ok, profileId } = await ctx.runMutation(
			internal.gifts.give.beginRecord,
			{}
		);
		if (!ok) {
			throw new ConvexError({
				code: ERROR_CODES.rateLimited,
				message: "Too many tries. Try again later.",
			});
		}
		const recorded = await claimVerifiedPurchases(ctx, profileId, giftProducts);
		return { recorded: recorded.filter(Boolean).length };
	},
	returns: v.object({ recorded: v.number() }),
});

/** `recordPurchases`'s caller and its rate limit: a mutation, since the limiter writes. */
export const beginRecord = internalMutation({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);
		const { ok } = await rateLimiter.limit(ctx, "giftPurchaseRecord", {
			key: profile._id,
		});
		return { ok, profileId: profile._id };
	},
	returns: v.object({ ok: v.boolean(), profileId: v.id("emotional_profiles") }),
});

/**
 * The caller's gifts given, newest first: what each gives, when it was
 * bought, its code and link, and whether it has been claimed. Never who
 * claimed it, when, or anything about their account (#1022).
 */
export const given = query({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);
		const gifts = await ctx.db
			.query("gifts")
			.withIndex("by_giverProfileId", (q) =>
				q.eq("giverProfileId", profile._id)
			)
			.order("desc")
			.take(GIVEN_LIMIT);
		return gifts.map((g) => ({
			claimed: g.status === "claimed",
			code: g.code,
			createdAt: g.createdAt,
			...(g.credits !== undefined && { credits: g.credits }),
			id: g._id,
			kind: g.kind,
			link: giftLink(g.code),
		}));
	},
	returns: v.array(
		v.object({
			claimed: v.boolean(),
			code: v.string(),
			createdAt: v.number(),
			credits: v.optional(v.number()),
			id: v.id("gifts"),
			kind: v.union(v.literal("credits"), v.literal("plus_month")),
			link: v.string(),
		})
	),
});
