import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { refill, releaseHold } from "../credits/credits";
import { recordUnreportedTalk } from "../credits/usage";
import { hasConnected } from "./openings";

export const TALK_HOLD_ERASE_BATCH = 25;

export async function drainTalkHolds(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	const now = Date.now();
	const rows = await ctx.db
		.query("talk_charges")
		.withIndex("by_emotionalProfileId", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.take(TALK_HOLD_ERASE_BATCH);
	const profile = await ctx.db.get("emotional_profiles", profileId);
	for (const row of rows) {
		if (profile && (await hasConnected(ctx, row))) {
			await recordUnreportedTalk(ctx, profile, row.startedAt);
		}
		await refill(ctx, profileId, now);
		await releaseHold(ctx, row, now);
	}
	return rows.length === TALK_HOLD_ERASE_BATCH;
}
