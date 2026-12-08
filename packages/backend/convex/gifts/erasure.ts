/**
 * What account deletion and a data wipe do to gifts (#1022, #1033, ADR
 * 0009). Ids, amounts and the code only.
 *
 * Deletion, the giver: their gifts stay, without their giver. A gift was
 * paid for, so an unclaimed one stays claimable by whoever holds its code,
 * and its row keeps the store transaction recorded once ever. Their typed
 * name and note (#1026) go with them, and so do the hashes of words they
 * checked before paying.
 *
 * Deletion, the recipient: the gifts they claimed stay claimed, without
 * their claimer: the credits went with the rest of their purchased credits,
 * and the row keeps what refunds and admin need. A Plus month waiting for
 * them, or being granted to them, goes with them too ("forfeited"): out of
 * the queue, no grant tried again, and never claimable again, since it was
 * theirs once they claimed it. The row stays, so its transaction can't be
 * recorded as a fresh gift and a later refund still finds it. A month
 * running, or being revoked, runs out on a RevenueCat customer no account
 * holds any more: nothing to do. So does a grant already sent to RevenueCat
 * when they went: it may land after all, and `granted` leaves the month
 * forfeited, so a forfeited month isn't proof it was never granted.
 *
 * A data wipe keeps every gift as it is, given or claimed: credits and Plus
 * months are purchases, not content. The giver's typed words go where no
 * one holds them, as a wipe treats their letters: the name and note on
 * every gift they gave that isn't claimed, and the checks they passed. A
 * claimed gift keeps them for its recipient, as a received letter keeps
 * its text.
 *
 * The gift offers they were shown (#1035) go with deletion and a wipe:
 * when Xolace invited them to give, and whether they passed, is about them.
 */
import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../_generated/server";

/** Gift rows (or signature checks) one pass or page erases. */
export const GIFT_ERASE_BATCH = 100;

/** One batch of the profile's gifts given lose their giver, name and note. True when more are left. */
export async function drainGiftsGiven(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	const gifts = await ctx.db
		.query("gifts")
		.withIndex("by_giverProfileId", (q) => q.eq("giverProfileId", profileId))
		.take(GIFT_ERASE_BATCH);
	for (const g of gifts) {
		await ctx.db.patch("gifts", g._id, {
			giverProfileId: undefined,
			name: undefined,
			note: undefined,
		});
	}
	return gifts.length === GIFT_ERASE_BATCH;
}

type PlusGrant = Doc<"gifts">["plusGrant"];

/**
 * What a Plus month keeps of its grant once its claimer is gone: a month
 * waiting, being granted or stopped is forfeited, keeping the end of a run
 * it had; any other (none, running, being revoked, refunded) stays as it is.
 */
function grantWithoutClaimer(gift: Doc<"gifts">): PlusGrant {
	const grant = gift.plusGrant;
	switch (grant?.state) {
		case "waiting":
		case "trying":
		case "stopped":
			return {
				state: "forfeited" as const,
				...(grant.endsAt !== undefined && { endsAt: grant.endsAt }),
			};
		default:
			return grant;
	}
}

/**
 * One batch of the profile's gifts claimed lose their claimer; their Plus
 * months waiting or being granted are forfeited. A month held for them, not
 * yet granted, reads as claimed: they claimed it, and it went with them.
 * True when more are left.
 */
export async function drainGiftsClaimed(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	const gifts = await ctx.db
		.query("gifts")
		.withIndex("by_claimerProfileId", (q) =>
			q.eq("claimerProfileId", profileId)
		)
		.take(GIFT_ERASE_BATCH);
	const now = Date.now();
	for (const g of gifts) {
		const plusGrant = grantWithoutClaimer(g);
		// Held for them while it was granted: they claimed it, it went with
		// them. No push or claim event: Xolace never saw the grant confirmed
		// (one already sent may still land on the orphaned customer), and the
		// claimer is gone.
		const heldForThem =
			plusGrant?.state === "forfeited" && g.status === "unclaimed";
		await ctx.db.patch("gifts", g._id, {
			claimerProfileId: undefined,
			plusGrant,
			...(heldForThem && {
				claimedAt: g.claimedAt ?? now,
				status: "claimed" as const,
			}),
		});
	}
	return gifts.length === GIFT_ERASE_BATCH;
}

/**
 * A data wipe's pass over the gifts a profile gave (#1033): each one not
 * claimed loses its name and note, nothing else. The rows stay under the
 * giver, so this pages through them, a transaction per page, scheduled by
 * the wipe's last pass (more than once is harmless).
 */
export const unsignGiftsGiven = internalMutation({
	args: {
		cursor: v.optional(v.string()),
		profileId: v.id("emotional_profiles"),
	},
	handler: async (ctx, { cursor, profileId }) => {
		const page = await ctx.db
			.query("gifts")
			.withIndex("by_giverProfileId", (q) => q.eq("giverProfileId", profileId))
			.paginate({ cursor: cursor ?? null, numItems: GIFT_ERASE_BATCH });
		for (const g of page.page) {
			const signed = g.name !== undefined || g.note !== undefined;
			if (signed && g.status !== "claimed") {
				await ctx.db.patch("gifts", g._id, {
					name: undefined,
					note: undefined,
				});
			}
		}
		if (!page.isDone) {
			await ctx.scheduler.runAfter(0, internal.gifts.erasure.unsignGiftsGiven, {
				cursor: page.continueCursor,
				profileId,
			});
		}
		return null;
	},
	returns: v.null(),
});

/** One batch of the profile's passed signature checks deleted. True when more are left. */
export async function drainGiftSignatureChecks(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	const checks = await ctx.db
		.query("gift_signature_checks")
		.withIndex("by_profileId_and_hash", (q) => q.eq("profileId", profileId))
		.take(GIFT_ERASE_BATCH);
	for (const c of checks) {
		await ctx.db.delete("gift_signature_checks", c._id);
	}
	return checks.length === GIFT_ERASE_BATCH;
}

/** One batch of the gift offers they were shown (#1035), deleted. True when more are left. */
export async function drainGiftOffers(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	const offers = await ctx.db
		.query("gift_offers")
		.withIndex("by_profileId_and_shownAt", (q) => q.eq("profileId", profileId))
		.take(GIFT_ERASE_BATCH);
	for (const o of offers) {
		await ctx.db.delete("gift_offers", o._id);
	}
	return offers.length === GIFT_ERASE_BATCH;
}
