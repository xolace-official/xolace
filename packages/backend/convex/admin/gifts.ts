/**
 * Admin's gift tools (#1034, spec #1022 "Admin and support"): look a gift up
 * by its code, list a profile's gifts given and received, and cancel an
 * unclaimed gift. Every function is an admin function: Convex refuses
 * anyone without the admin role.
 *
 * Facts only. A gift's typed name and note are its giver's words to whoever
 * holds the code, and no support case in the spec needs them, so staff see
 * only whether it was signed (`signed`, `noted`); the returns validator
 * refuses the words themselves. Staff goodwill grants stay
 * `admin/credits.grantGoodwill`: a gift always means a user paid for it.
 */
import { ConvexError, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { giftByCode } from "../gifts/claim";
import { adminMutation, adminQuery } from "../lib/adminAuth";

/** Gifts each list on a profile shows, newest bought first. */
const LIST_LIMIT = 50;

/** Bad input from the admin app: no `ERROR_CODES` entry fits an admin-only refusal. */
const invalid = (message: string) =>
	new ConvexError({ code: "invalid_args", message });

const adminGiftValidator = v.object({
	_id: v.id("gifts"),
	/** When staff cancelled it, and which admin (Clerk user id). */
	cancelledAt: v.optional(v.number()),
	cancelledBy: v.optional(v.string()),
	claimedAt: v.optional(v.number()),
	/**
	 * Who claimed it. On an "unclaimed" Plus month, who it's held for while
	 * its grant is tried.
	 */
	claimerProfileId: v.optional(v.id("emotional_profiles")),
	code: v.string(),
	createdAt: v.number(),
	/** A credit gift's size; absent on a Plus month (one month). */
	credits: v.optional(v.number()),
	/** Absent once the giver deleted their account. */
	giverProfileId: v.optional(v.id("emotional_profiles")),
	kind: v.union(v.literal("credits"), v.literal("plus_month")),
	/** Whether the giver added a note. Never the note. */
	noted: v.boolean(),
	/** A Plus month's grant, as `gifts/plusMonth.ts` keeps it. */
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
	/** When the store refunded it to the giver; a claimed gift stays "claimed". */
	refundedAt: v.optional(v.number()),
	/** Whether the giver signed it with a name. Never the name. */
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

/** What staff see of a gift: everything but the giver's name and note. */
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
 * `moreReceived` say a list was cut. Both through an index.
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
 * back; a refund stays the store's (`credits/refunds.ts`). Refuses a
 * claimed or refunded gift, and a Plus month held for its claimer while
 * RevenueCat grants it (still "unclaimed", but theirs: a grant may already
 * be landing). Cancelling a gift already cancelled changes nothing and
 * answers `already: true`, so a double click is harmless.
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
