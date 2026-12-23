import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

/**
 * How a maker stands with the shelf (#1193). A pause has no end: it lasts until
 * an admin lifts it, and holds back submissions alone, never sharing by link.
 * Nothing pauses anyone yet: takedowns will (#1248).
 */

export const standingOf = (
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
) =>
	ctx.db
		.query("kit_maker_standing")
		.withIndex("by_emotionalProfileId", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.unique();

export const makerPaused = async (
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> =>
	(await standingOf(ctx, profileId))?.pausedAt !== undefined;

/** Account deletion alone: a data wipe keeps a pause, or it would lift one. */
export async function drainMakerStanding(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	const standing = await standingOf(ctx, profileId);
	if (standing) {
		await ctx.db.delete("kit_maker_standing", standing._id);
	}
	return false;
}
