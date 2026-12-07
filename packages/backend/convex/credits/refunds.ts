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
 * pack's are from its buyer (`gifts/refunds.ts`). It counts toward the
 * giver's flag, never the claimer's. A Plus-month gift's refund (#1031)
 * cancels it the same way before it's claimed; after, the month is revoked
 * or leaves the queue, and its row names no one, since no credits moved.
 */
import { type ObjectType, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import {
	internalMutation,
	type MutationCtx,
	type QueryCtx,
} from "../_generated/server";
import { takeBackGift } from "../gifts/refunds";
import { giftProductOf } from "../lib/shared";
import { packCredits } from "./config";
import { takeBackPack } from "./credits";

type ProfileId = Id<"emotional_profiles">;

const refundArgs = {
	eventId: v.string(),
	productId: v.string(),
	transactionId: v.string(),
};

/**
 * What one refund took, as its row in `credit_pack_refunds` keeps it, and
 * who asked the store for it: the flag counts it on them.
 */
type Taken = {
	askedBy: ProfileId | undefined;
	/** Whose purchased credits it took back. */
	from: ProfileId | undefined;
	giftId?: Id<"gifts">;
	owed: number;
	productId: string;
	requested: number;
	takenBack: number;
};

/**
 * Refunds that flag a profile for admin: their own packs, each once
 * granted, and gifts they gave, each once recorded (#1030).
 */
const REFUNDS_TO_FLAG = 2;
/**
 * Refund rows read per profile to count their packs' refunds: rows of
 * gifts they claimed are skipped, and only a few people get many.
 */
const REFUND_ROWS_READ = 100;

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
	profileId: ProfileId,
	cap: number
) {
	const rows = await ctx.db
		.query("credit_pack_refunds")
		.withIndex("by_emotionalProfileId", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.take(REFUND_ROWS_READ);
	const packs = Math.min(
		cap,
		rows.filter((row) => row.giftId === undefined).length
	);
	if (packs >= cap) {
		return packs;
	}
	const gifts = await ctx.db
		.query("gifts")
		.withIndex("by_giverProfileId_and_refundedAt", (q) =>
			q.eq("giverProfileId", profileId).gt("refundedAt", 0)
		)
		.take(cap - packs);
	return packs + gifts.length;
}

/** Flags a profile once it asked for `REFUNDS_TO_FLAG` refunds. */
async function flagIfRepeated(
	ctx: MutationCtx,
	profileId: ProfileId,
	now: number
) {
	const profile = await ctx.db.get("emotional_profiles", profileId);
	if (!profile || profile.creditPackRefundsFlaggedAt !== undefined) {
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
 * else (a subscription).
 */
const familyOf = (productId: string) => {
	if (packCredits(productId) !== undefined) {
		return "pack";
	}
	const gift = giftProductOf(productId);
	if (!gift) {
		return;
	}
	return gift.kind === "credits" ? "credit gift" : "Plus-month gift";
};

/**
 * A pack's refund, or a refund matching nothing recorded. No grant:
 * nothing to take, but its row keeps the transaction from ever being
 * recorded (`recordPurchaseOnce` checks it), as a pack or a gift.
 */
async function takeBackGrant(
	ctx: MutationCtx,
	args: ObjectType<typeof refundArgs>,
	grant: Doc<"credit_pack_grants"> | null
): Promise<Taken> {
	// A grant whose account was deleted kept no owner (#1008): its credits
	// were forfeited with the account.
	const owner = grant?.emotionalProfileId;
	const profile = owner ? await ctx.db.get("emotional_profiles", owner) : null;
	const { owed, takenBack } =
		grant && profile
			? await takeBackPack(ctx, {
					credits: grant.credits,
					productId: grant.productId,
					profileId: profile._id,
					transactionId: args.transactionId,
				})
			: { owed: 0, takenBack: 0 };
	return {
		askedBy: owner,
		from: owner,
		owed,
		productId: grant?.productId ?? args.productId,
		requested: grant?.credits ?? 0,
		takenBack,
	};
}

/**
 * Applies a store refund of a credit pack or a gift (#1030, #1031) once per
 * transaction, logs it, and flags whoever asked for it once it's their
 * second. Returns the credits taken back now (0 for a redelivery, a gift
 * not claimed, or a purchase never recorded).
 */
export const refund = internalMutation({
	args: refundArgs,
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
		let taken: Taken;
		if (gift) {
			taken = await takeBackGift(ctx, gift, now);
		} else {
			const family = grant ? "pack" : familyOf(args.productId);
			if (!family) {
				return { takenBack: 0 }; // a subscription's refund
			}
			if (!grant) {
				// Rare when ids line up (a refund ahead of its grant). Loud, because
				// it is also what a refund keyed by a different id than its grant
				// looks like (#972), and that one takes nothing from anyone.
				console.error(
					`[credits] ${family} refund matches no purchase: transaction ${args.transactionId}, product ${args.productId}, event ${args.eventId}`
				);
			}
			taken = await takeBackGrant(ctx, args, grant);
		}
		await ctx.db.insert("credit_pack_refunds", {
			emotionalProfileId: taken.from,
			eventId: args.eventId,
			...(taken.giftId && { giftId: taken.giftId }),
			...(taken.owed > 0 && { owed: taken.owed }),
			productId: taken.productId,
			refundedAt: now,
			requested: taken.requested,
			takenBack: taken.takenBack,
			transactionId: args.transactionId,
		});
		if (taken.askedBy) {
			await flagIfRepeated(ctx, taken.askedBy, now);
		}
		return { takenBack: taken.takenBack };
	},
	returns: v.object({ takenBack: v.number() }),
});
