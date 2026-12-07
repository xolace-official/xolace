/**
 * Refunded credit packs (#969). RevenueCat sends a store refund of a
 * one-time purchase to the pack webhook as a CANCELLATION ("A subscription or
 * non-renewing purchase was canceled or refunded", its webhook docs), which
 * `oneTimePurchases.asOneTimeRefund` reads; `transaction_id` is the store
 * transaction the grant was keyed by. A pack can't be unsubscribed, so every
 * CANCELLATION of one is a refund or a revocation (CUSTOMER_SUPPORT for a
 * store or support refund; Google's DEVELOPER_INITIATED; Apple's UNKNOWN)
 * except the reasons only a subscription can have. A subscription's own
 * cancellation never matches a pack grant, so it changes nothing.
 *
 * The refund takes the pack's credits back from whoever it was granted to,
 * not whoever the event names (a TRANSFER may have moved the purchase since),
 * from purchased credits only and never below zero. Credits a talk in
 * progress holds are taken when it gives them back (`owed` on the row). It
 * is recorded once per transaction, so a redelivery or a second event for it
 * takes nothing more,
 * and a refund seen before any grant keeps the transaction from ever being
 * granted. A second refunded pack on one profile flags it for admin (#971);
 * nothing is blocked.
 *
 * A credit gift's refund (#1030) arrives the same way, on its giver's
 * transaction. Unclaimed, the gift turns "refunded" and its code stops
 * working; claimed, its credits are taken back from its claimer as a
 * pack's are from its buyer. It counts toward the giver's flag, never the
 * claimer's. A Plus-month gift's refund changes nothing until #1031.
 */
import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import {
	internalMutation,
	type MutationCtx,
	type QueryCtx,
} from "../_generated/server";
import { giftProductOf } from "../lib/shared";
import { packCredits } from "./config";
import { takeBackPack } from "./credits";

type RefundArgs = {
	eventId: string;
	productId: string;
	transactionId: string;
};

/**
 * Refunds that flag a profile for admin: their own packs, each once
 * granted, and gifts they gave, each once recorded (#1030).
 */
const REFUNDS_TO_FLAG = 2;

/** The refund recorded for a store transaction, if any. */
export const refundOf = (ctx: QueryCtx, transactionId: string) =>
	ctx.db
		.query("credit_pack_refunds")
		.withIndex("by_transactionId", (q) => q.eq("transactionId", transactionId))
		.first();

/**
 * How many refunds this profile asked the store for, counted up to `cap`:
 * of their own packs, and of gifts they gave (#1030). A refunded gift they
 * claimed is its giver's refund, not theirs, though its row names them.
 */
export async function refundsAskedBy(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	cap: number
) {
	let count = 0;
	const theirs = ctx.db
		.query("credit_pack_refunds")
		.withIndex("by_emotionalProfileId", (q) =>
			q.eq("emotionalProfileId", profileId)
		);
	for await (const row of theirs) {
		if (count >= cap) {
			return count;
		}
		if (row.giftId === undefined) {
			count += 1;
		}
	}
	if (count >= cap) {
		return count;
	}
	const giftsRefunded = await ctx.db
		.query("gifts")
		.withIndex("by_giverProfileId_and_refundedAt", (q) =>
			q.eq("giverProfileId", profileId).gt("refundedAt", 0)
		)
		.take(cap - count);
	return count + giftsRefunded.length;
}

/** Flags a profile once it asked for `REFUNDS_TO_FLAG` refunds. */
async function flagIfRepeated(
	ctx: MutationCtx,
	profile: Doc<"emotional_profiles">,
	now: number
) {
	if (profile.creditPackRefundsFlaggedAt !== undefined) {
		return;
	}
	if (
		(await refundsAskedBy(ctx, profile._id, REFUNDS_TO_FLAG)) >= REFUNDS_TO_FLAG
	) {
		await ctx.db.patch("emotional_profiles", profile._id, {
			creditPackRefundsFlaggedAt: now,
		});
	}
}

/**
 * Which one-time family a refunded product not recorded here belongs to:
 * a refund before its purchase still blocks it. Undefined for anything
 * else, a Plus-month gift included until #1031.
 */
const familyOf = (productId: string) => {
	if (packCredits(productId) !== undefined) {
		return "pack";
	}
	return giftProductOf(productId)?.kind === "credits"
		? "credit gift"
		: undefined;
};

/**
 * A store refund of a credit gift (#1030), once per transaction. An
 * unclaimed gift turns "refunded", so its code stops working. A claimed one
 * stays claimed (the giver learns only that), and its credits are taken
 * back from its claimer as a refunded pack's are from its buyer: purchased
 * credits only, never below zero, what a talk in progress holds once it
 * gives it back. A claimer whose account was deleted forfeited them
 * already. Either way the gift notes when it was refunded, for the giver's
 * flag.
 */
async function refundCreditGift(
	ctx: MutationCtx,
	args: RefundArgs,
	gift: Doc<"gifts">,
	now: number
) {
	await ctx.db.patch("gifts", gift._id, {
		refundedAt: now,
		...(gift.status === "unclaimed" && { status: "refunded" as const }),
	});
	const requested = gift.status === "claimed" ? (gift.credits ?? 0) : 0;
	const claimer =
		requested > 0 && gift.claimerProfileId
			? await ctx.db.get("emotional_profiles", gift.claimerProfileId)
			: null;
	const { owed, takenBack } = claimer
		? await takeBackPack(ctx, {
				credits: requested,
				productId: gift.productId,
				profileId: claimer._id,
				transactionId: args.transactionId,
			})
		: { owed: 0, takenBack: 0 };
	await ctx.db.insert("credit_pack_refunds", {
		emotionalProfileId: claimer?._id,
		eventId: args.eventId,
		giftId: gift._id,
		...(owed > 0 && { owed }),
		productId: gift.productId,
		refundedAt: now,
		requested,
		takenBack,
		transactionId: args.transactionId,
	});
	const giver = gift.giverProfileId
		? await ctx.db.get("emotional_profiles", gift.giverProfileId)
		: null;
	if (giver) {
		await flagIfRepeated(ctx, giver, now);
	}
	return { takenBack };
}

/**
 * Applies a store refund of a credit pack once per transaction. Returns the
 * credits taken back now (0 for a redelivery or a pack never granted).
 */
export const refund = internalMutation({
	args: {
		eventId: v.string(),
		productId: v.string(),
		transactionId: v.string(),
	},
	handler: async (ctx, args) => {
		if (await refundOf(ctx, args.transactionId)) {
			return { takenBack: 0 };
		}
		const now = Date.now();
		const grant = await ctx.db
			.query("credit_pack_grants")
			.withIndex("by_transactionId", (q) =>
				q.eq("transactionId", args.transactionId)
			)
			.first();
		const gift = grant
			? null
			: await ctx.db
					.query("gifts")
					.withIndex("by_transactionId", (q) =>
						q.eq("transactionId", args.transactionId)
					)
					.first();
		if (gift) {
			// A Plus month's refund is #1031's: until then it changes nothing.
			return gift.kind === "credits"
				? await refundCreditGift(ctx, args, gift, now)
				: { takenBack: 0 };
		}
		const family = grant ? "pack" : familyOf(args.productId);
		if (!family) {
			return { takenBack: 0 }; // a subscription's refund, or a Plus month's
		}
		// No grant: nothing to take, but the row keeps the transaction from
		// ever being recorded (`recordPurchaseOnce` checks it), as a pack or a
		// credit gift. A deleted account forfeited its credits already:
		// nothing to take either.
		if (!grant) {
			// Rare when ids line up (a refund ahead of its grant). Loud, because
			// it is also what a refund keyed by a different id than its grant
			// looks like (#972), and that one takes nothing from anyone.
			console.error(
				`[credits] ${family} refund matches no purchase: transaction ${args.transactionId}, product ${args.productId}, event ${args.eventId}`
			);
		}
		// A grant whose account was deleted kept no owner (#1008): its credits
		// were forfeited with the account.
		const owner = grant?.emotionalProfileId;
		const profile = owner
			? await ctx.db.get("emotional_profiles", owner)
			: null;
		const { owed, takenBack } =
			grant && profile
				? await takeBackPack(ctx, {
						credits: grant.credits,
						productId: grant.productId,
						profileId: profile._id,
						transactionId: args.transactionId,
					})
				: { owed: 0, takenBack: 0 };
		await ctx.db.insert("credit_pack_refunds", {
			emotionalProfileId: owner,
			eventId: args.eventId,
			...(owed > 0 && { owed }),
			productId: grant?.productId ?? args.productId,
			refundedAt: now,
			requested: grant?.credits ?? 0,
			takenBack,
			transactionId: args.transactionId,
		});
		if (profile) {
			await flagIfRepeated(ctx, profile, now);
		}
		return { takenBack };
	},
	returns: v.object({ takenBack: v.number() }),
});
