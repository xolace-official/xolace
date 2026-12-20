import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { awardAchievement } from "../achievements/award";
import { awardShowingUpRung, awardStreakRungs } from "../achievements/ladders";
import type { MilestoneDetail } from "./milestones";
import { isStreakMilestone } from "./milestones";
import { earnFreeze, SAVER_CAP, settleStreak } from "./state";

export type ActivityActionType = Doc<"activity_log">["actionType"];

export const ACTION_WEIGHTS: Record<ActivityActionType, number> = {
	daily_mood: 1,
	library: 1,
	listen: 1,
	quotes: 0,
	reflect: 1,
	sit_with_this: 1,
	vent: 1,
};

const countsTowardStreak = (actionType: ActivityActionType) =>
	ACTION_WEIGHTS[actionType] > 0;

export function localDayKey(timestampMs: number, timezone: string): string {
	try {
		return new Intl.DateTimeFormat("en-CA", {
			day: "2-digit",
			month: "2-digit",
			timeZone: timezone,
			year: "numeric",
		}).format(new Date(timestampMs));
	} catch {
		return new Intl.DateTimeFormat("en-CA", {
			day: "2-digit",
			month: "2-digit",
			timeZone: "UTC",
			year: "numeric",
		}).format(new Date(timestampMs));
	}
}

/**
 * keeps the deprecated currentStreak / longestStreak mirror on
 * emotional_profiles in sync — old app binaries still read those directly
 */
export async function recordActivity(
	ctx: MutationCtx,
	args: {
		emotionalProfileId: Id<"emotional_profiles">;
		actionType: ActivityActionType;
		timestamp?: number;
	}
): Promise<void> {
	const profile = await ctx.db.get(
		"emotional_profiles",
		args.emotionalProfileId
	);
	if (!profile) {
		return;
	}

	const now = args.timestamp ?? Date.now();
	const state = await settleStreak(ctx, profile, now);
	const dayKey = localDayKey(now, state.timezone);
	const previousDayKey = state.lastCoveredDay;

	const dayRows = await ctx.db
		.query("activity_log")
		.withIndex("by_emotionalProfileId_and_dayKey_and_actionType", (q) =>
			q.eq("emotionalProfileId", args.emotionalProfileId).eq("dayKey", dayKey)
		)
		.collect();
	const existing = dayRows.find((r) => r.actionType === args.actionType);
	const firstShowedUp =
		countsTowardStreak(args.actionType) &&
		!dayRows.some((r) => countsTowardStreak(r.actionType)) &&
		dayKey > (profile.lastShowedUpDay ?? "");

	if (existing) {
		await ctx.db.patch("activity_log", existing._id, {
			count: existing.count + 1,
			updatedAt: now,
		});
	} else {
		await ctx.db.insert("activity_log", {
			actionType: args.actionType,
			count: 1,
			createdAt: now,
			dayKey,
			emotionalProfileId: args.emotionalProfileId,
			updatedAt: now,
		});
	}

	const isSession = args.actionType === "reflect" || args.actionType === "vent";
	if (isSession) {
		await awardAchievement(ctx, args.emotionalProfileId, "first-session", now);
	}
	if (args.actionType === "sit_with_this") {
		await awardAchievement(ctx, args.emotionalProfileId, "sat-with-it", now);
	}
	if (args.actionType === "listen") {
		await awardAchievement(ctx, args.emotionalProfileId, "first-listen", now);
	}

	if (!countsTowardStreak(args.actionType)) {
		return;
	}

	let newStreak: number;
	let { freezes } = state;
	let savers = profile.streakSavers ?? 0;
	let brokenStreak: Doc<"emotional_profiles">["brokenStreak"];
	let added: MilestoneDetail["added"] | undefined;
	if (previousDayKey === undefined) {
		newStreak = 1;
	} else if (dayKey <= previousDayKey) {
		newStreak = Math.max(profile.currentStreak, 1);
	} else if (previousDayKey === shiftDayKey(dayKey, -1)) {
		newStreak = profile.currentStreak + 1;
		freezes = await earnFreeze(ctx, profile, dayKey, newStreak, freezes);
		if (isStreakMilestone(newStreak)) {
			const before = { freezes: state.freezes, savers };
			savers = Math.min(savers + 1, SAVER_CAP);
			added = milestoneAdded(before, { freezes, savers });
		}
	} else {
		newStreak = 1;
		if (profile.currentStreak > 0) {
			brokenStreak = {
				lastCoveredDay: previousDayKey,
				streak: profile.currentStreak,
			};
		}
	}

	const daysShowedUp = (profile.daysShowedUp ?? 0) + 1;
	const previousLongestStreak = profile.longestStreak ?? profile.currentStreak;
	const newLongestStreak = Math.max(newStreak, previousLongestStreak);

	await ctx.db.patch("emotional_profiles", args.emotionalProfileId, {
		currentStreak: newStreak,
		longestStreak: newLongestStreak,
		streakFreezes: freezes,
		...(savers !== (profile.streakSavers ?? 0) && { streakSavers: savers }),
		...(brokenStreak && { brokenStreak }),
		...(firstShowedUp && { daysShowedUp, lastShowedUpDay: dayKey }),
		...(args.actionType === "reflect" && {
			lastSessionAt: Math.max(now, profile.lastSessionAt ?? 0),
		}),
		updatedAt: now,
	});
	await awardStreakRungs(
		ctx,
		args.emotionalProfileId,
		{ from: previousLongestStreak, to: newLongestStreak },
		now,
		added && newStreak > previousLongestStreak
			? {
					detail: {
						added,
						dayKey,
						week: (
							await showedUpWeek(ctx, args.emotionalProfileId, dayKey)
						).map((day) => day.showedUp),
					},
					rung: newStreak,
				}
			: undefined
	);
	if (firstShowedUp) {
		await awardShowingUpRung(ctx, args.emotionalProfileId, daysShowedUp, now);
	}
}

export function milestoneAdded(
	before: { savers: number; freezes: number },
	after: { savers: number; freezes: number }
): MilestoneDetail["added"] {
	if (after.savers > before.savers) {
		return "saver";
	}
	return after.freezes > before.freezes ? "freeze" : "nothing";
}

const WEEK_DAYS = 7;

export async function showedUpWeek(
	ctx: QueryCtx | MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">,
	dayKey: string
): Promise<{ dayKey: string; showedUp: boolean }[]> {
	const first = shiftDayKey(dayKey, 1 - WEEK_DAYS);
	const shown = new Set<string>();
	for await (const row of ctx.db
		.query("activity_log")
		.withIndex("by_emotionalProfileId_and_dayKey_and_actionType", (q) =>
			q
				.eq("emotionalProfileId", emotionalProfileId)
				.gte("dayKey", first)
				.lte("dayKey", dayKey)
		)) {
		if (countsTowardStreak(row.actionType)) {
			shown.add(row.dayKey);
		}
	}
	return Array.from({ length: WEEK_DAYS }, (_, i) => {
		const day = shiftDayKey(first, i);
		return { dayKey: day, showedUp: shown.has(day) };
	});
}

export function dayStartMs(dayKey: string, timezone: string): number {
	const naive = Date.parse(`${dayKey}T00:00:00Z`);
	let guess = naive;
	for (let i = 0; i < 2; i++) {
		guess = naive - (wallClockMs(guess, timezone) - guess);
	}
	return guess;
}

function wallClockMs(timestampMs: number, timezone: string): number {
	const parts = new Intl.DateTimeFormat("en-CA", {
		day: "2-digit",
		hour: "2-digit",
		hourCycle: "h23",
		minute: "2-digit",
		month: "2-digit",
		second: "2-digit",
		timeZone: timezone,
		year: "numeric",
	}).format(new Date(timestampMs));
	// "YYYY-MM-DD, HH:MM:SS"
	return Date.parse(`${parts.replace(", ", "T")}Z`);
}

export function shiftDayKey(dayKey: string, days: number): string {
	const date = new Date(`${dayKey}T00:00:00Z`);
	date.setUTCDate(date.getUTCDate() + days);
	return date.toISOString().slice(0, 10);
}
