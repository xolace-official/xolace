import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import type { MilestoneDetail } from "../streaks/milestones";
import { awardAchievement } from "./award";
import {
	type GoalCounter,
	ladderRungsThrough,
	ladderTop,
	nextStreakRungAfter,
	showingUpRungAt,
} from "./catalog";

export async function awardLadderRungs(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">,
	counter: GoalCounter,
	count: number,
	earnedAt: number
): Promise<void> {
	for (const rung of ladderRungsThrough(counter, count)) {
		await awardAchievement(ctx, emotionalProfileId, rung, earnedAt);
	}
}

export async function awardReadRungs(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">,
	earnedAt: number
): Promise<void> {
	const finished = await ctx.db
		.query("library_reads")
		.withIndex("by_emotionalProfileId_and_finishedAt_and_lastReadAt", (q) =>
			q.eq("emotionalProfileId", emotionalProfileId).gt("finishedAt", 0)
		)
		.take(ladderTop("pieces_read"));
	await awardLadderRungs(
		ctx,
		emotionalProfileId,
		"pieces_read",
		finished.length,
		earnedAt
	);
}

export async function awardShowingUpRung(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">,
	daysShowedUp: number,
	earnedAt: number
): Promise<void> {
	const rung = showingUpRungAt(daysShowedUp);
	if (rung) {
		await awardAchievement(ctx, emotionalProfileId, rung, earnedAt);
	}
}

export async function awardStreakRungs(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">,
	longestStreak: { from: number; to: number },
	earnedAt: number,
	milestone?: { rung: number; detail: MilestoneDetail }
): Promise<void> {
	for (
		let rung = nextStreakRungAfter(longestStreak.from);
		rung <= longestStreak.to;
		rung = nextStreakRungAfter(rung)
	) {
		await awardAchievement(
			ctx,
			emotionalProfileId,
			`streak-${rung}`,
			earnedAt,
			milestone?.rung === rung ? milestone.detail : undefined
		);
	}
}
