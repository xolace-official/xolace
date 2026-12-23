import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { KIT_REPORT } from "../lib/shared";
import { dropPauseNotices, noteStanding } from "./notices";

/**
 * How a maker stands with the shelf (#1193). A pause has no end: it lasts until
 * an admin lifts it. It holds back submissions, never sharing by link, and a
 * Xolacer's kits aren't vouched for meanwhile. Three delistings in 90 days pause
 * a maker (#1247); takedowns and admins will too (#1248), through `pauseMaker`.
 */

const BATCH = 50;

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
 * Whether they're a Xolacer now, with a profile to show. Pausing their own chats
 * changes nothing here: that profile stays theirs.
 */
export async function isXolacerNow(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	const user = await ctx.db
		.query("users")
		.withIndex("by_emotional_profile", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.unique();
	if (!user?.isXolacer) {
		return false;
	}
	const profile = await ctx.db
		.query("xolacer_profiles")
		.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profileId))
		.unique();
	return profile?.complete === true;
}

/**
 * Whether Xolace still vouches for a Xolacer's kits (#1246): they're one now,
 * their submissions aren't paused and none of their kits was taken down.
 */
export async function xolacerInGoodStanding(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	if (
		!(await isXolacerNow(ctx, profileId)) ||
		(await makerPaused(ctx, profileId))
	) {
		return false;
	}
	const takenDown = await ctx.db
		.query("kits")
		.withIndex("by_maker_and_shelf", (q) =>
			q.eq("makerUserId", profileId).eq("shelf", "taken_down")
		)
		.first();
	return takenDown === null;
}

/**
 * Pauses a maker's submissions; one paused already stays as they were. `kit` is
 * the one that brought it on, for the notice.
 */
export async function pauseMaker(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	kit: Doc<"kits">,
	by: Pick<Doc<"kit_maker_standing">, "pausedBy" | "pausedFor">
): Promise<void> {
	const standing = await standingOf(ctx, profileId);
	if (standing?.pausedAt !== undefined) {
		return;
	}
	const pause = {
		pausedAt: Date.now(),
		pausedBy: by.pausedBy,
		pausedFor: by.pausedFor,
	};
	if (standing) {
		await ctx.db.patch("kit_maker_standing", standing._id, pause);
	} else {
		await ctx.db.insert("kit_maker_standing", {
			emotionalProfileId: profileId,
			...pause,
		});
	}
	await noteStanding(ctx, kit, { kind: "submissions_paused" });
}

/**
 * When a maker's kits were delisted, newest first: what the rules count and
 * admin shows. Not one the team dismissed, nor one for content that went away,
 * which says nothing of its maker.
 */
export async function delistedTimes(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	{ limit, since = 0 }: { limit: number; since?: number }
): Promise<number[]> {
	const times: number[] = [];
	for await (const { at, dismissed, reason } of ctx.db
		.query("kit_delistings")
		.withIndex("by_makerUserId_and_at", (q) =>
			q.eq("makerUserId", profileId).gte("at", since)
		)
		.order("desc")) {
		if (!dismissed && reason !== "content_gone") {
			times.push(at);
		}
		if (times.length === limit) {
			break;
		}
	}
	return times;
}

/**
 * Whether enough delistings to pause came within 90 days of each other, in the 90
 * up to `end` or since. Once an admin can lift a pause by hand (#1248), only those
 * after the lift count: `since` then starts no earlier than when they lifted it.
 */
const tooManyDelistings = async (
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	end: number
): Promise<boolean> => {
	const times = await delistedTimes(ctx, profileId, {
		limit: BATCH,
		since: end - KIT_REPORT.pauseWindowMs,
	});
	return times.some((newest, i) => {
		const oldest = times[i + KIT_REPORT.delistingsToPause - 1];
		return oldest !== undefined && newest - oldest <= KIT_REPORT.pauseWindowMs;
	});
};

export async function pauseForDelistings(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	kit: Doc<"kits">
): Promise<void> {
	if (await tooManyDelistings(ctx, profileId, Date.now())) {
		await pauseMaker(ctx, profileId, kit, { pausedFor: "delistings" });
	}
}

/**
 * A dismissed report leaves no pause behind. One the other delistings earn
 * without it stays, however long ago that was, and so does one an admin gave.
 */
export async function liftForDismissed(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<void> {
	const standing = await standingOf(ctx, profileId);
	if (
		standing?.pausedAt !== undefined &&
		standing.pausedFor === "delistings" &&
		!(await tooManyDelistings(ctx, profileId, standing.pausedAt))
	) {
		await ctx.db.patch("kit_maker_standing", standing._id, {
			pausedAt: undefined,
			pausedFor: undefined,
		});
		await dropPauseNotices(ctx, profileId);
	}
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
	const delistings = await ctx.db
		.query("kit_delistings")
		.withIndex("by_makerUserId_and_at", (q) => q.eq("makerUserId", profileId))
		.take(BATCH);
	// What was done to the kit stays on record; whose it was goes.
	for (const { _id } of delistings) {
		await ctx.db.patch("kit_delistings", _id, { makerUserId: undefined });
	}
	return delistings.length === BATCH;
}
