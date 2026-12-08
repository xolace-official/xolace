/**
 * What account deletion does to a person's credits records. Purchased
 * credits are forfeited with the account and never move to another one
 * (glossary, "purchased credits"):
 *
 * - `credit_pack_grants` and `credit_pack_refunds` are kept without their
 *   owner. A store transaction is granted once ever (`packs.grant` checks
 *   both), so dropping them would let the same store account claim a
 *   forfeited pack again on a new Xolace account, and a later store refund
 *   would match no grant. Ids and amounts only; a refund's `owed` goes too,
 *   with nothing left to take it from.
 * - `credit_goodwill_grants` go: staff's reason is about the person, and
 *   nothing reads a grant without its profile. The ledger keeps the
 *   movement itself (`goodwill:<grantId>`).
 * - The ledger (the credits component) is kept: it has no delete, and holds
 *   no text, only amounts, keys and references under the profile id as a
 *   string, which names no one once the profile is gone.
 *
 * Talk holds go first (`talk/erasure.ts`) and piece holds with the pieces
 * (`pieces/erasure.ts`): a hold released while a refund is still owed pays
 * it, so the records wait until no hold is open.
 */
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

type ProfileId = Id<"emotional_profiles">;

/** Rows each table gives up in one pass: plain patches and deletes. */
export const CREDIT_RECORD_ERASE_BATCH = 100;

/** Whether the profile still has a hold open, of either kind. */
async function holdsOpen(ctx: MutationCtx, profileId: ProfileId) {
	const talk = await ctx.db
		.query("talk_charges")
		.withIndex("by_emotionalProfileId", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.first();
	if (talk) {
		return true;
	}
	const fixed = await ctx.db
		.query("credit_holds")
		.withIndex("by_emotionalProfileId", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.first();
	return fixed !== null;
}

/**
 * One batch of each credits table: pack refunds and grants lose their
 * owner, goodwill grants go. Waits (true) while a hold is still open. True
 * when anything is left.
 */
export async function drainCreditRecords(
	ctx: MutationCtx,
	profileId: ProfileId
): Promise<boolean> {
	if (await holdsOpen(ctx, profileId)) {
		return true;
	}
	const refunds = await ctx.db
		.query("credit_pack_refunds")
		.withIndex("by_emotionalProfileId", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.take(CREDIT_RECORD_ERASE_BATCH);
	for (const r of refunds) {
		await ctx.db.patch("credit_pack_refunds", r._id, {
			emotionalProfileId: undefined,
			owed: undefined,
		});
	}
	const grants = await ctx.db
		.query("credit_pack_grants")
		.withIndex("by_emotionalProfileId", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.take(CREDIT_RECORD_ERASE_BATCH);
	for (const g of grants) {
		await ctx.db.patch("credit_pack_grants", g._id, {
			emotionalProfileId: undefined,
		});
	}
	const goodwill = await ctx.db
		.query("credit_goodwill_grants")
		.withIndex("by_emotionalProfileId", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.take(CREDIT_RECORD_ERASE_BATCH);
	for (const g of goodwill) {
		await ctx.db.delete("credit_goodwill_grants", g._id);
	}
	return [refunds, grants, goodwill].some(
		(rows) => rows.length === CREDIT_RECORD_ERASE_BATCH
	);
}
