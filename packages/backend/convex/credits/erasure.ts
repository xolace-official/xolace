import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

type ProfileId = Id<"emotional_profiles">;

export const CREDIT_RECORD_ERASE_BATCH = 100;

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
