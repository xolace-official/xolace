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

/**
 * Whether Xolace still vouches for a Xolacer's kits (#1246): they're one now,
 * their submissions aren't paused and none of their kits was taken down. Pausing
 * their own chats changes nothing here.
 */
export async function xolacerInGoodStanding(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	const user = await ctx.db
		.query("users")
		.withIndex("by_emotional_profile", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.unique();
	if (!user?.isXolacer || (await makerPaused(ctx, profileId))) {
		return false;
	}
	const profile = await ctx.db
		.query("xolacer_profiles")
		.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profileId))
		.unique();
	const takenDown = await ctx.db
		.query("kits")
		.withIndex("by_maker_and_shelf", (q) =>
			q.eq("makerUserId", profileId).eq("shelf", "taken_down")
		)
		.first();
	return profile?.complete === true && takenDown === null;
}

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
