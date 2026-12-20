import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import type { MilestoneDetail } from "../streaks/milestones";
import {
	type Achievement,
	type AchievementId,
	findAchievement,
} from "./catalog";
import { scheduleMissedBadgeCheck } from "./push";

export const FOLD_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

export async function awardAchievement(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">,
	achievementId: AchievementId,
	earnedAt: number = Date.now(),
	milestone?: MilestoneDetail
): Promise<boolean> {
	const achievement = findAchievement(achievementId);
	if (!achievement) {
		return false;
	}
	const profile = await ctx.db.get("emotional_profiles", emotionalProfileId);
	if (!profile) {
		return false;
	}
	const backfilled = profile.achievementsBackfilledAt !== undefined;
	const earned = await insertAward(ctx, profile, achievement, {
		achievementId,
		earnedAt,
		source: backfilled ? "live" : "backfill",
		...(milestone && { milestone }),
	});
	if (earned && backfilled) {
		await scheduleMissedBadgeCheck(ctx, profile);
		await ctx.scheduler.runAfter(
			FOLD_AFTER_MS,
			internal.achievements.unlock.foldUnseen,
			{ achievementId, emotionalProfileId }
		);
	}
	return earned;
}

export async function insertAward(
	ctx: MutationCtx,
	profile: Doc<"emotional_profiles">,
	achievement: Achievement,
	award: {
		achievementId: AchievementId;
		earnedAt: number;
		source: Doc<"user_achievements">["source"];
		milestone?: MilestoneDetail;
	}
): Promise<boolean> {
	const existing = await ctx.db
		.query("user_achievements")
		.withIndex("by_emotionalProfileId_and_achievementId", (q) =>
			q
				.eq("emotionalProfileId", profile._id)
				.eq("achievementId", award.achievementId)
		)
		.unique();
	if (existing) {
		return false;
	}

	await ctx.db.insert("user_achievements", {
		...award,
		emotionalProfileId: profile._id,
		sparks: achievement.sparks,
	});
	await ctx.db.patch("emotional_profiles", profile._id, {
		sparkBalance: (profile.sparkBalance ?? 0) + achievement.sparks,
		sparksEarned: (profile.sparksEarned ?? 0) + achievement.sparks,
	});
	return true;
}
