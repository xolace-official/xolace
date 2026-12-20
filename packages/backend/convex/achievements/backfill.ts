import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	internalAction,
	internalMutation,
	internalQuery,
	type MutationCtx,
} from "../_generated/server";
import { firstStreamMessageAt } from "../integrations/stream";
import { ACTION_WEIGHTS, localDayKey } from "../streaks/activityLog";
import { insertAward } from "./award";
import {
	type AchievementId,
	findAchievement,
	nextStreakRungAfter,
	rungsCounting,
} from "./catalog";

const SESSION_LIMIT = 250;
const ACTIVITY_LIMIT = 5000;
const READ_LIMIT = 1000;
const CONVERSATION_LIMIT = 500;
const CHAT_PAGE_SIZE = 50;

async function awardBackfilled(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">,
	achievementId: AchievementId,
	earnedAt: number
): Promise<void> {
	const held = await ctx.db
		.query("user_achievements")
		.withIndex("by_emotionalProfileId_and_achievementId", (q) =>
			q
				.eq("emotionalProfileId", emotionalProfileId)
				.eq("achievementId", achievementId)
		)
		.unique();
	if (held) {
		if (held.source === "backfill" && earnedAt < held.earnedAt) {
			await ctx.db.patch("user_achievements", held._id, { earnedAt });
		}
		return;
	}
	const achievement = findAchievement(achievementId);
	const profile = await ctx.db.get("emotional_profiles", emotionalProfileId);
	if (achievement && profile) {
		await insertAward(ctx, profile, achievement, {
			achievementId,
			earnedAt,
			source: "backfill",
		});
	}
}

interface Award {
	achievementId: AchievementId;
	earnedAt: number;
}

function earliest(times: readonly (number | undefined)[]): number | undefined {
	const known = times.filter((t) => t !== undefined);
	return known.length > 0 ? Math.min(...known) : undefined;
}

export async function backfillProfile(
	ctx: MutationCtx,
	profile: Doc<"emotional_profiles">
): Promise<void> {
	if (profile.achievementsBackfilledAt !== undefined) {
		return;
	}
	const now = Date.now();
	const profileId = profile._id;

	const preferences = await ctx.db
		.query("preferences")
		.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profileId))
		.unique();
	const timezone = preferences?.notifications.timezone ?? "UTC";
	const sessions = await ctx.db
		.query("sessions")
		.withIndex("by_profile_state", (q) =>
			q.eq("emotionalProfileId", profileId).eq("state", "completed")
		)
		.take(SESSION_LIMIT);
	const activity = await ctx.db
		.query("activity_log")
		.withIndex("by_emotionalProfileId_and_dayKey_and_actionType", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.take(ACTIVITY_LIMIT);
	const reads = await ctx.db
		.query("library_reads")
		.withIndex("by_emotionalProfileId_and_finishedAt_and_lastReadAt", (q) =>
			q.eq("emotionalProfileId", profileId).gt("finishedAt", 0)
		)
		.take(READ_LIMIT);
	const firstSaved = await ctx.db
		.query("daily_quotes")
		.withIndex("by_profile_saved", (q) =>
			q.eq("emotionalProfileId", profileId).gt("savedAt", 0)
		)
		.first();
	const finishedKindling = await ctx.db
		.query("paths")
		.withIndex("by_profile_and_status", (q) =>
			q.eq("emotionalProfileId", profileId).eq("status", "completed")
		)
		.first();
	const requests = await ctx.db
		.query("xolacer_conversations")
		.withIndex("by_user_and_status", (q) => q.eq("userProfileId", profileId))
		.take(CONVERSATION_LIMIT);

	const loggedAt = (...types: Doc<"activity_log">["actionType"][]) =>
		activity
			.filter((r) => types.includes(r.actionType))
			.map((r) => r.createdAt);
	const endedAt = (matches: (s: Doc<"sessions">) => unknown = () => true) =>
		sessions.filter(matches).map((s) => s.completedAt);
	const solo = endedAt(
		(s) => s.pathChosen === "solo" && s.pathCompleted && s.exerciseId
	);

	const oneOffs: [AchievementId, number | undefined][] = [
		["joined", profile.createdAt],
		[
			"first-session",
			earliest([
				...endedAt(),
				...loggedAt("reflect", "vent"),
				profile.firstSessionAt,
			]),
		],
		["first-talk", earliest(endedAt((s) => s.entryType === "talk"))],
		["first-quote", firstSaved?.savedAt],
		["sat-with-it", earliest([...solo, ...loggedAt("sit_with_this")])],
		["first-exercise", earliest(solo)],
		["first-kindling", finishedKindling ? now : undefined],
		["asked-for-chat", earliest(requests.map((r) => r._creationTime))],
		["shared-reflection", earliest(endedAt((s) => s.contributedReflection))],
		["first-listen", earliest(loggedAt("listen"))],
	];
	const awards: Award[] = oneOffs.flatMap(([achievementId, earnedAt]) =>
		earnedAt === undefined ? [] : [{ achievementId, earnedAt }]
	);

	const best = Math.max(profile.longestStreak ?? 0, profile.currentStreak);
	for (
		let rung = nextStreakRungAfter(0);
		rung <= best;
		rung = nextStreakRungAfter(rung)
	) {
		awards.push({ achievementId: `streak-${rung}`, earnedAt: now });
	}

	const readTimes = reads.flatMap((r) =>
		r.finishedAt === undefined ? [] : [r.finishedAt]
	);
	const unlockTimes = (profile.unlockedDomains ?? [])
		.map((u) => u.at)
		.sort((a, b) => a - b);
	for (const [counter, times] of [
		["pieces_read", readTimes],
		["areas_unlocked", unlockTimes],
	] as const) {
		for (const rung of rungsCounting(counter)) {
			const earnedAt = times[rung.target - 1];
			if (earnedAt !== undefined) {
				awards.push({ achievementId: rung.achievementId, earnedAt });
			}
		}
	}

	const firstOfDay = new Map<string, number>();
	const showedUp = (dayKey: string, at: number) => {
		firstOfDay.set(dayKey, Math.min(at, firstOfDay.get(dayKey) ?? at));
	};
	for (const row of activity) {
		if (ACTION_WEIGHTS[row.actionType] > 0) {
			showedUp(row.dayKey, row.createdAt);
		}
	}
	const logStart =
		earliest(activity.map((r) => r.createdAt)) ?? Number.POSITIVE_INFINITY;
	for (const at of [...endedAt(), ...readTimes]) {
		if (at !== undefined && at < logStart) {
			showedUp(localDayKey(at, timezone), at);
		}
	}
	const dayStarts = [...firstOfDay]
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([, at]) => at);
	const daysShowedUp = Math.max(profile.daysShowedUp ?? 0, dayStarts.length);
	for (const rung of rungsCounting("days_showed_up")) {
		if (rung.target <= daysShowedUp) {
			awards.push({
				achievementId: rung.achievementId,
				earnedAt: dayStarts[rung.target - 1] ?? now,
			});
		}
	}

	for (const { achievementId, earnedAt } of awards) {
		await awardBackfilled(ctx, profileId, achievementId, earnedAt);
	}
	await ctx.db.patch("emotional_profiles", profileId, {
		achievementsBackfilledAt: now,
		daysShowedUp,
	});
}

export const xolacerChatPage = internalQuery({
	args: { cursor: v.union(v.string(), v.null()) },
	handler: async (ctx, { cursor }) => {
		const page = await ctx.db
			.query("xolacer_conversations")
			.paginate({ cursor, numItems: CHAT_PAGE_SIZE });
		const pending: { channelId: string; seekerId: Id<"emotional_profiles"> }[] =
			[];
		for (const conversation of page.page) {
			if (
				conversation.acceptedAt === undefined ||
				conversation.streamChannelId === undefined
			) {
				continue;
			}
			const held = await ctx.db
				.query("user_achievements")
				.withIndex("by_emotionalProfileId_and_achievementId", (q) =>
					q
						.eq("emotionalProfileId", conversation.userProfileId)
						.eq("achievementId", "first-xolacer-chat")
				)
				.unique();
			if (held?.source !== "live") {
				pending.push({
					channelId: conversation.streamChannelId,
					seekerId: conversation.userProfileId,
				});
			}
		}
		return {
			continueCursor: page.continueCursor,
			isDone: page.isDone,
			pending,
		};
	},
	returns: v.object({
		continueCursor: v.string(),
		isDone: v.boolean(),
		pending: v.array(
			v.object({
				channelId: v.string(),
				seekerId: v.id("emotional_profiles"),
			})
		),
	}),
});

export const awardXolacerChat = internalMutation({
	args: {
		earnedAt: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),
	},
	handler: async (ctx, { earnedAt, emotionalProfileId }) => {
		await awardBackfilled(
			ctx,
			emotionalProfileId,
			"first-xolacer-chat",
			earnedAt
		);
		return null;
	},
	returns: v.null(),
});

export const backfillXolacerChats = internalAction({
	args: { cursor: v.optional(v.union(v.string(), v.null())) },
	handler: async (ctx, { cursor = null }) => {
		const { continueCursor, isDone, pending } = await ctx.runQuery(
			internal.achievements.backfill.xolacerChatPage,
			{ cursor }
		);
		for (const { channelId, seekerId } of pending) {
			try {
				const earnedAt = await firstStreamMessageAt(channelId, seekerId);
				if (earnedAt !== null) {
					await ctx.runMutation(
						internal.achievements.backfill.awardXolacerChat,
						{ earnedAt, emotionalProfileId: seekerId }
					);
				}
			} catch (error) {
				console.warn("[achievements] Xolacer chat backfill skipped", error);
			}
		}
		if (!isDone) {
			await ctx.scheduler.runAfter(
				0,
				internal.achievements.backfill.backfillXolacerChats,
				{ cursor: continueCursor }
			);
		}
		return null;
	},
	returns: v.null(),
});
