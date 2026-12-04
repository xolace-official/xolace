/**
 * Refunded credit packs (#969). RevenueCat sends a store refund of a
 * one-time purchase to the pack webhook as a CANCELLATION ("A subscription or
 * non-renewing purchase was canceled or refunded", its webhook docs);
 * `transaction_id` is the store transaction the grant was keyed by. A pack
 * can't be unsubscribed, so every CANCELLATION of one is a refund or a
 * revocation (CUSTOMER_SUPPORT for a store or support refund; Google's
 * DEVELOPER_INITIATED; Apple's UNKNOWN) except the reasons only a
 * subscription can have. A subscription's own cancellation never matches a
 * pack grant, so it changes nothing.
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
 */
import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import {
	internalMutation,
	type MutationCtx,
	type QueryCtx,
} from "../_generated/server";
import { packCredits } from "./config";
import { takeBackPack } from "./credits";
import { isObject, text } from "./storePurchases";

/** Refunded packs, each once granted, that flag a profile for admin. */
const REFUNDS_TO_FLAG = 2;

/** `cancel_reason`s only a subscription can have: never a pack refund. */
const SUBSCRIPTION_ONLY_REASONS = new Set([
	"UNSUBSCRIBE",
	"COMMITMENT_UNSUBSCRIBE",
	"BILLING_ERROR",
	"PRICE_INCREASE",
	"SUBSCRIPTION_PAUSED",
]);

/** A webhook body's refund of a one-time purchase, or null for anything else. */
export function asPackRefund(body: unknown) {
	const event = isObject(body) ? body.event : null;
	if (
		!isObject(event) ||
		event.type !== "CANCELLATION" ||
		SUBSCRIPTION_ONLY_REASONS.has(text(event.cancel_reason))
	) {
		return null;
	}
	const refund = {
		environment: text(event.environment),
		eventId: text(event.id),
		productId: text(event.product_id),
		store: text(event.store),
		transactionId:
			text(event.transaction_id) || text(event.original_transaction_id),
	};
	return refund.eventId && refund.productId && refund.transactionId
		? refund
		: null;
}

/** The refund recorded for a store transaction, if any. */
export const refundOf = (ctx: QueryCtx, transactionId: string) =>
	ctx.db
		.query("credit_pack_refunds")
		.withIndex("by_transactionId", (q) => q.eq("transactionId", transactionId))
		.first();

/** Flags a profile once it has `REFUNDS_TO_FLAG` refunded packs. */
async function flagIfRepeated(
	ctx: MutationCtx,
	profile: Doc<"emotional_profiles">,
	now: number
) {
	if (profile.creditPackRefundsFlaggedAt !== undefined) {
		return;
	}
	const refunds = await ctx.db
		.query("credit_pack_refunds")
		.withIndex("by_emotionalProfileId", (q) =>
			q.eq("emotionalProfileId", profile._id)
		)
		.take(REFUNDS_TO_FLAG);
	if (refunds.length >= REFUNDS_TO_FLAG) {
		await ctx.db.patch("emotional_profiles", profile._id, {
			creditPackRefundsFlaggedAt: now,
		});
	}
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
		if (!(grant || packCredits(args.productId) !== undefined)) {
			return { takenBack: 0 }; // not a pack: a subscription's refund
		}
		// No grant: nothing to take, but the row keeps the transaction from
		// ever being granted (`packs.grant` checks it). A deleted account
		// forfeited its credits already: nothing to take either.
		if (!grant) {
			// Rare when ids line up (a refund ahead of its grant). Loud, because
			// it is also what a refund keyed by a different id than its grant
			// looks like (#972), and that one takes nothing from anyone.
			console.error(
				`[credits] pack refund matches no grant: transaction ${args.transactionId}, product ${args.productId}, event ${args.eventId}`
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
