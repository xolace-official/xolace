import { ConvexError, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { giftByCode } from "../gifts/claim";
import { adminMutation, adminQuery } from "../lib/adminAuth";

const LIST_LIMIT = 50;

const invalid = (message: string) =>
	new ConvexError({ code: "invalid_args", message });

const adminGiftValidator = v.object({
	_id: v.id("gifts"),
	cancelledAt: v.optional(v.number()),
	cancelledBy: v.optional(v.string()),
	claimedAt: v.optional(v.number()),
	claimerProfileId: v.optional(v.id("emotional_profiles")),
	code: v.string(),
	createdAt: v.number(),
	credits: v.optional(v.number()),
	giverProfileId: v.optional(v.id("emotional_profiles")),
	kind: v.union(v.literal("credits"), v.literal("plus_month")),
	noted: v.boolean(),
	plusGrant: v.optional(
		v.object({
			endsAt: v.optional(v.number()),
			state: v.union(
				v.literal("trying"),
				v.literal("granted"),
				v.literal("stopped"),
				v.literal("revoking"),
				v.literal("waiting"),
				v.literal("refunded"),
				v.literal("forfeited")
			),
		})
	),
	productId: v.string(),
	refundedAt: v.optional(v.number()),
	signed: v.boolean(),
	source: v.union(v.literal("webhook"), v.literal("app")),
	status: v.union(
		v.literal("unclaimed"),
		v.literal("claimed"),
		v.literal("cancelled"),
		v.literal("refunded")
	),
	transactionId: v.string(),
});

const adminViewOf = (gift: Doc<"gifts">) => ({
	_id: gift._id,
	...(gift.cancelledAt !== undefined && { cancelledAt: gift.cancelledAt }),
	...(gift.cancelledBy !== undefined && { cancelledBy: gift.cancelledBy }),
	...(gift.claimedAt !== undefined && { claimedAt: gift.claimedAt }),
	...(gift.claimerProfileId !== undefined && {
		claimerProfileId: gift.claimerProfileId,
	}),
	code: gift.code,
	createdAt: gift.createdAt,
	...(gift.credits !== undefined && { credits: gift.credits }),
	...(gift.giverProfileId !== undefined && {
		giverProfileId: gift.giverProfileId,
	}),
	kind: gift.kind,
	noted: gift.note !== undefined,
	...(gift.plusGrant !== undefined && {
		plusGrant: {
			...(gift.plusGrant.endsAt !== undefined && {
				endsAt: gift.plusGrant.endsAt,
			}),
			state: gift.plusGrant.state,
		},
	}),
	productId: gift.productId,
	...(gift.refundedAt !== undefined && { refundedAt: gift.refundedAt }),
	signed: gift.name !== undefined,
	source: gift.source,
	status: gift.status,
	transactionId: gift.transactionId,
});

/**
 * The gift with this code, typed any way the claim accepts it (case,
 * spaces, the dash), or null when there's none.
 */
export const byCode = adminQuery({
	args: { code: v.string() },
	handler: async (ctx, { code }) => {
		const gift = await giftByCode(ctx, code);
		return gift && adminViewOf(gift);
	},
	returns: v.union(v.null(), adminGiftValidator),
});

/**
 * The gifts a profile gave and the gifts it received (claimed, or a Plus
 * month held for it), newest bought first, the latest 50 of each by when
 * they were bought (received ones too, not by when claimed); `moreGiven` /
 * `moreReceived` say a list was cut.
 */
export const ofProfile = adminQuery({
	args: { profileId: v.id("emotional_profiles") },
	handler: async (ctx, { profileId }) => {
		const given = await ctx.db
			.query("gifts")
			.withIndex("by_giverProfileId", (q) => q.eq("giverProfileId", profileId))
			.order("desc")
			.take(LIST_LIMIT + 1);
		const received = await ctx.db
			.query("gifts")
			.withIndex("by_claimerProfileId", (q) =>
				q.eq("claimerProfileId", profileId)
			)
			.order("desc")
			.take(LIST_LIMIT + 1);
		return {
			given: given.slice(0, LIST_LIMIT).map(adminViewOf),
			moreGiven: given.length > LIST_LIMIT,
			moreReceived: received.length > LIST_LIMIT,
			received: received.slice(0, LIST_LIMIT).map(adminViewOf),
		};
	},
	returns: v.object({
		given: v.array(adminGiftValidator),
		moreGiven: v.boolean(),
		moreReceived: v.boolean(),
		received: v.array(adminGiftValidator),
	}),
});

/**
 * Cancels an unclaimed gift, for a mistaken or abused one: its code stops
 * working (a claim answers `gift_cancelled`). Records when and which admin.
 *
 * Not a refund: no store call, no credits move, and the giver isn't paid
 * back. Refuses a claimed or refunded gift, and a Plus month held for its
 * claimer while RevenueCat grants it. Cancelling a gift already cancelled
 * changes nothing and answers `already: true`.
 */
export const cancel = adminMutation({
	args: { giftId: v.id("gifts") },
	handler: async (ctx, { giftId }) => {
		const gift = await ctx.db.get("gifts", giftId);
		if (!gift) {
			throw invalid("No gift with that id");
		}
		if (gift.status === "cancelled") {
			return { already: true };
		}
		if (gift.status === "claimed") {
			throw invalid("A claimed gift can't be cancelled");
		}
		if (gift.status === "refunded") {
			throw invalid("A refunded gift is already cancelled by its refund");
		}
		if (gift.claimerProfileId !== undefined) {
			throw invalid(
				"This Plus month is held for the person who claimed it while it's granted; it can't be cancelled"
			);
		}
		await ctx.db.patch("gifts", giftId, {
			cancelledAt: Date.now(),
			cancelledBy: ctx.identity.subject,
			status: "cancelled",
		});
		return { already: false };
	},
	returns: v.object({ already: v.boolean() }),
});
