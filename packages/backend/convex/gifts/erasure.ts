/**
 * What account deletion does to the gifts a person gave (#1022): they stay,
 * without their giver. A gift was paid for, so an unclaimed one stays
 * claimable by whoever holds its code, and its row keeps the store
 * transaction recorded once ever. Ids, amounts and the code only.
 *
 * The gifts a person claimed (#1025) stay claimed, without their claimer:
 * the credits went with the rest of their purchased credits, and the row
 * keeps what refunds and admin need.
 *
 * The giver's typed name and note (#1026) go with them, and so do the
 * hashes of words they checked before paying. The rest of gifts' erasure
 * is #1033: a recipient's waiting Plus months go with the recipient.
 */
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

/** Gifts detached from their giver in one pass. */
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

/** One batch of the profile's gifts claimed lose their claimer. True when more are left. */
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
	for (const g of gifts) {
		await ctx.db.patch("gifts", g._id, { claimerProfileId: undefined });
	}
	return gifts.length === GIFT_ERASE_BATCH;
}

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
