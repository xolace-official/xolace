/**
 * What account deletion does to a person's talk holds: every open one is
 * released and its `talk_charges` row goes, as the talk-time sweep would
 * do two hours on, but before the profile does. Without this a hold
 * outlives its profile, and the sweep finds it with no one to give back to.
 * No text either way: ids and amounts only.
 */
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { refill, releaseHold } from "../credits/credits";
import { recordUnreportedTalk } from "../credits/usage";
import { hasConnected } from "./openings";

/**
 * Holds one pass releases. Each is several ledger writes; a person has one
 * or two open at most.
 */
export const TALK_HOLD_ERASE_BATCH = 25;

/**
 * One batch of the profile's open talk holds, each released whole and its
 * row deleted. One that connected was a call the provider billed with no
 * webhook to settle it now: admin's usage counts it as unreported, as the
 * sweep does. Runs before the sessions go, which say whether it connected.
 * True when the batch was full.
 */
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
