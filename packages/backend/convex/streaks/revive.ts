import { ConvexError, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { type MutationCtx, mutation } from "../_generated/server";
import { awardStreakRungs } from "../achievements/ladders";
import { requireAuth } from "../lib/auth";
import { localDayKey } from "./activityLog";
import { isStreakMilestone } from "./milestones";
import { earnFreeze, SAVER_CAP, settleStreak } from "./state";

export async function reviveStreak(
	ctx: MutationCtx,
	profile: Doc<"emotional_profiles">,
	now: number = Date.now()
): Promise<number> {
	const { revive, freezes, timezone } = await settleStreak(ctx, profile, now);
	if (!revive) {
		throw new ConvexError({ code: "no_revive_available" });
	}

	let savers = (profile.streakSavers ?? 0) - 1;
	let streakFreezes = freezes;
	if (revive.streak !== profile.currentStreak) {
		const revived = { ...profile, streakRevivedDay: revive.gapDay };
		streakFreezes = await earnFreeze(
			ctx,
			revived,
			localDayKey(now, timezone),
			revive.streak,
			freezes
		);
		if (isStreakMilestone(revive.streak)) {
			savers = Math.min(savers + 1, SAVER_CAP);
		}
	}

	const previousLongestStreak = profile.longestStreak ?? profile.currentStreak;
	const longestStreak = Math.max(revive.streak, previousLongestStreak);
	await ctx.db.patch("emotional_profiles", profile._id, {
		brokenStreak: undefined,
		currentStreak: revive.streak,
		longestStreak,
		streakFreezes,
		streakRevivedDay: revive.gapDay,
		streakSavers: savers,
		updatedAt: now,
	});
	await awardStreakRungs(
		ctx,
		profile._id,
		{ from: previousLongestStreak, to: longestStreak },
		now
	);
	return revive.streak;
}

export const revive = mutation({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);
		return reviveStreak(ctx, profile);
	},
	returns: v.number(),
});
