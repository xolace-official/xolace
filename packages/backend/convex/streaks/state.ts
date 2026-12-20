import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import {
	type MutationCtx,
	mutation,
	type QueryCtx,
} from "../_generated/server";
import { requireAuth } from "../lib/auth";
import { updateNotificationPrefs } from "../lib/notificationPrefs";
import { FREEZE_CAP, FREEZE_EARN_EVERY } from "../lib/streakFreezes";
import { ACTION_WEIGHTS, localDayKey, shiftDayKey } from "./activityLog";

const DAY_MS = 24 * 60 * 60 * 1000;

export async function earnFreeze(
	ctx: QueryCtx,
	profile: Doc<"emotional_profiles">,
	dayKey: string,
	streak: number,
	freezes: number
): Promise<number> {
	const lastFrozen = [
		(
			await ctx.db
				.query("frozen_days")
				.withIndex("by_emotionalProfileId_and_dayKey", (q) =>
					q.eq("emotionalProfileId", profile._id)
				)
				.order("desc")
				.first()
		)?.dayKey,
		profile.streakRevivedDay,
	]
		.filter((day) => day !== undefined)
		.sort()
		.pop();
	const run =
		lastFrozen === undefined
			? streak
			: Math.min(
					streak,
					(Date.parse(dayKey) - Date.parse(lastFrozen)) / DAY_MS
				);
	return run > 0 && run % FREEZE_EARN_EVERY === 0
		? Math.min(freezes + 1, FREEZE_CAP)
		: freezes;
}

export interface StreakState {
	bridge: string[];
	freezes: number;
	lastCoveredDay: string | undefined;
	revive?: { streak: number; gapDay: string };
	streak: number;
	timezone: string;
}

export async function profileTimezone(
	ctx: QueryCtx,
	profile: Doc<"emotional_profiles">
): Promise<string> {
	const preferences = await ctx.db
		.query("preferences")
		.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profile._id))
		.unique();
	return preferences?.notifications.timezone ?? "UTC";
}

export const SAVER_CAP = 1;

export async function streakState(
	ctx: QueryCtx,
	profile: Doc<"emotional_profiles">,
	now: number
): Promise<StreakState> {
	const timezone = await profileTimezone(ctx, profile);
	const today = localDayKey(now, timezone);
	const freezes = profile.streakFreezes ?? 0;

	const recentLogs = await ctx.db
		.query("activity_log")
		.withIndex("by_emotionalProfileId_and_dayKey_and_actionType", (q) =>
			q.eq("emotionalProfileId", profile._id)
		)
		.order("desc")
		.take(20);
	const lastQualifying =
		recentLogs.find((log) => ACTION_WEIGHTS[log.actionType] > 0)?.dayKey ??
		(profile.lastSessionAt === undefined
			? undefined
			: localDayKey(profile.lastSessionAt, timezone));
	const lastFrozen = (
		await ctx.db
			.query("frozen_days")
			.withIndex("by_emotionalProfileId_and_dayKey", (q) =>
				q.eq("emotionalProfileId", profile._id)
			)
			.order("desc")
			.first()
	)?.dayKey;
	const lastCoveredDay = [lastQualifying, lastFrozen, profile.streakRevivedDay]
		.filter((day) => day !== undefined)
		.sort()
		.pop();

	const savers = profile.streakSavers ?? 0;
	const reviveOffer = (streak: number, coveredDay: string) =>
		savers > 0 &&
		today === shiftDayKey(coveredDay, 2) &&
		profile.streakRevivedDay !== shiftDayKey(coveredDay, 1)
			? { gapDay: shiftDayKey(coveredDay, 1), streak }
			: undefined;

	if (lastCoveredDay === undefined || profile.currentStreak === 0) {
		return { bridge: [], freezes, lastCoveredDay, streak: 0, timezone };
	}

	const missed = (Date.parse(today) - Date.parse(lastCoveredDay)) / DAY_MS - 1;
	if (missed > freezes) {
		const revive = reviveOffer(profile.currentStreak, lastCoveredDay);
		return {
			bridge: [],
			freezes,
			lastCoveredDay,
			streak: 0,
			timezone,
			...(revive && { revive }),
		};
	}

	const bridge: string[] = [];
	for (let i = 1; i <= missed; i++) {
		bridge.push(shiftDayKey(lastCoveredDay, i));
	}
	const broken = profile.brokenStreak;
	const revive =
		broken &&
		reviveOffer(broken.streak + profile.currentStreak, broken.lastCoveredDay);
	return {
		bridge,
		freezes: freezes - bridge.length,
		lastCoveredDay,
		streak: profile.currentStreak,
		timezone,
		...(revive && { revive }),
	};
}

export async function settleStreak(
	ctx: MutationCtx,
	profile: Doc<"emotional_profiles">,
	now: number
): Promise<StreakState> {
	const state = await streakState(ctx, profile, now);
	if (state.bridge.length === 0) {
		return state;
	}

	for (const dayKey of state.bridge) {
		await ctx.db.insert("frozen_days", {
			createdAt: now,
			dayKey,
			emotionalProfileId: profile._id,
		});
	}
	await ctx.db.patch("emotional_profiles", profile._id, {
		streakFreezes: state.freezes,
		updatedAt: now,
	});
	return {
		...state,
		bridge: [],
		lastCoveredDay: state.bridge.at(-1),
	};
}

async function unseenFrozenDays(
	ctx: QueryCtx,
	profile: Doc<"emotional_profiles">
) {
	return await ctx.db
		.query("frozen_days")
		.withIndex("by_emotionalProfileId_and_dayKey", (q) =>
			q
				.eq("emotionalProfileId", profile._id)
				.gt("dayKey", profile.freezeAckedDay ?? "")
		)
		.order("desc")
		.take(10);
}

export async function settleOnOpen(
	ctx: MutationCtx,
	profile: Doc<"emotional_profiles">,
	now: number = Date.now()
): Promise<number> {
	await settleStreak(ctx, profile, now);
	return (await unseenFrozenDays(ctx, profile)).length;
}

/** App open: the read-time recompute that makes a bridged gap durable. */
export const settle = mutation({
	args: { timezone: v.optional(v.string()) },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		if (
			args.timezone &&
			isValidTimezone(args.timezone) &&
			args.timezone !== (await profileTimezone(ctx, profile))
		) {
			await updateNotificationPrefs(ctx, profile._id, {
				timezone: args.timezone,
			});
		}
		return await settleOnOpen(ctx, profile);
	},
	returns: v.number(),
});

function isValidTimezone(timezone: string): boolean {
	try {
		// The constructor throws on an unknown time zone.
		new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(0);
		return true;
	} catch {
		return false;
	}
}

export async function acknowledgeFrozenDays(
	ctx: MutationCtx,
	profile: Doc<"emotional_profiles">
) {
	const [latest] = await unseenFrozenDays(ctx, profile);
	if (latest) {
		await ctx.db.patch("emotional_profiles", profile._id, {
			freezeAckedDay: latest.dayKey,
		});
	}
}

export const acknowledgeFreezes = mutation({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);
		await acknowledgeFrozenDays(ctx, profile);
		return null;
	},
	returns: v.null(),
});
