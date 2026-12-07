/**
 * Store refunds of credit gifts (#1030, ADR 0009). The refund reaches the
 * pack webhook on the giver's transaction, and `credits/refunds.ts` logs it
 * once per transaction and flags the giver; this is what it does to the
 * gift. A Plus-month gift's refund is #1031's: it changes nothing yet.
 */
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { takeBackPack } from "../credits/credits";

/**
 * Applies a credit gift's refund to the gift. Unclaimed (or cancelled by
 * staff), it turns "refunded" if it was claimable, so its code stops
 * working, and nothing is taken. Claimed, it stays claimed (the giver
 * learns only that), and its credits are taken back from its claimer as a
 * refunded pack's are from its buyer: purchased credits only, never below
 * zero, what a talk in progress holds once it gives it back. A claimer
 * whose account was deleted forfeited them already. Either way the gift
 * notes when it was refunded, for the giver's repeated-refund flag.
 */
export async function takeBackGift(
	ctx: MutationCtx,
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
				transactionId: gift.transactionId,
			})
		: { owed: 0, takenBack: 0 };
	return {
		askedBy: gift.giverProfileId,
		from: claimer?._id,
		giftId: gift._id,
		owed,
		productId: gift.productId,
		requested,
		takenBack,
	};
}
