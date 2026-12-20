import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { reflectionRank } from "./lib/aggregates";
import { requireAuth } from "./lib/auth";
import { seededDisplayName, validateDisplayName } from "./lib/displayName";
import { hasPremium } from "./lib/premium";
import { clientNow, queryNowArg } from "./lib/queryClock";
import { WEEKS_BACK_MAX } from "./lib/shared";
import { insightFeatureValidator } from "./lib/validators";
import {
	type DayDetail,
	dayDetail,
	dayDetailValidator,
	WEEK_MAX_MOMENTS,
} from "./profile/weekDetail";
import { streakState } from "./streaks/state";

/** Full profile summary for the profile screen. */
export const getSummary = query({
	args: { now: queryNowArg },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);

		const prefs = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profile._id))
			.unique();

		const premium = await hasPremium(ctx, profile);
		const allWords = profile.frequentWords ?? [];
		const recentWords = premium ? allWords.slice(0, 4) : allWords.slice(0, 1);

		const streak = await streakState(ctx, profile, clientNow(args.now));

		return {
			avatarId: prefs?.avatarId ?? "default",
			currentStreak: streak.streak,
			displayName: prefs?.displayName ?? seededDisplayName(profile._id),
			dominantEmotionTags: profile.dominantEmotionTags,
			firstSessionAt: profile.firstSessionAt ?? null,
			longestStreak: profile.longestStreak ?? profile.currentStreak,
			premiumRequired: !premium,
			recentWords,
			sessionCount: profile.sessionCount,
			streakFreezes: streak.freezes,
			typicalUsagePattern: profile.typicalUsagePattern ?? null,
			wordCount: allWords.length,
		};
	},
	returns: v.object({
		avatarId: v.string(),
		currentStreak: v.number(),
		displayName: v.string(),
		dominantEmotionTags: v.array(v.string()),
		firstSessionAt: v.union(v.number(), v.null()),
		longestStreak: v.number(),
		premiumRequired: v.boolean(),
		recentWords: v.array(v.object({ count: v.number(), word: v.string() })),
		sessionCount: v.number(),
		streakFreezes: v.number(),
		typicalUsagePattern: v.union(
			v.object({ dayOfWeek: v.number(), hourOfDay: v.number() }),
			v.null()
		),
		wordCount: v.number(),
	}),
});

/**
 * Mood delta — majority bucket from last 10 sessions with postSessionMood set.
 * Returns null if fewer than 3 data points (not enough to show a pattern).
 */
export const getMoodDelta = query({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);

		const sessions = await ctx.db
			.query("sessions")
			.withIndex("by_profile_time", (q) =>
				q.eq("emotionalProfileId", profile._id)
			)
			.order("desc")
			.take(30);

		const moods = sessions
			.filter((s) => s.postSessionMood !== undefined)
			.slice(0, 10)
			.map(
				(s) => s.postSessionMood as "lighter" | "same" | "heavier" | "unsure"
			);

		if (moods.length < 3) {
			return null;
		}

		const counts: Record<string, number> = {
			heavier: 0,
			lighter: 0,
			same: 0,
			unsure: 0,
		};
		for (const m of moods) {
			counts[m] += 1;
		}

		const [topBucket, topCount] = (
			Object.entries(counts) as [string, number][]
		).reduce((a, b) => (b[1] > a[1] ? b : a));

		if (topCount / moods.length < 0.4) {
			return "mixed" as const;
		}
		return topBucket as "lighter" | "same" | "heavier" | "unsure" | "mixed";
	},
	returns: v.union(
		v.null(),
		v.literal("lighter"),
		v.literal("same"),
		v.literal("heavier"),
		v.literal("unsure"),
		v.literal("mixed")
	),
});

const RANK_MIN_SESSIONS = 5;

const RANK_MIN_POPULATION = (() => {
	const parsed = Number(process.env.RANK_MIN_POPULATION);
	return Number.isFinite(parsed) && parsed > 0 ? parsed : 50;
})();

/**
 * Percentile rank by session count, for the "among the fires" profile card.
 *
 * The population is everyone with at least one completed session — NOT every
 * signup.
 *
 * Ties are excluded from the numerator, so "more than N%" means N% have
 * strictly fewer moments than you.
 */
export const getReflectionRank = query({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);

		const mine = profile.sessionCount;

		if (mine < RANK_MIN_SESSIONS) {
			return {
				remaining: RANK_MIN_SESSIONS - mine,
				sessionCount: mine,
				status: "pending" as const,
				threshold: RANK_MIN_SESSIONS,
			};
		}

		const reflectors = { lower: { inclusive: true, key: 1 } } as const;
		const population = await reflectionRank.count(ctx, { bounds: reflectors });

		if (population < RANK_MIN_POPULATION) {
			return { sessionCount: mine, status: "warming" as const };
		}

		const below = await reflectionRank.count(ctx, {
			bounds: {
				lower: { inclusive: true, key: 1 },
				upper: { inclusive: false, key: mine },
			},
		});

		const percentile = Math.min(Math.floor((below / population) * 100), 99);

		return { percentile, sessionCount: mine, status: "ranked" as const };
	},
	returns: v.union(
		v.object({
			remaining: v.number(),
			sessionCount: v.number(),
			status: v.literal("pending"),
			threshold: v.number(),
		}),
		v.object({
			sessionCount: v.number(),
			status: v.literal("warming"),
		}),
		v.object({
			percentile: v.number(),
			sessionCount: v.number(),
			status: v.literal("ranked"),
		})
	),
});

const MAX_WEEKS_BACK = WEEKS_BACK_MAX;
const MONTH_LABELS = [
	"Jan",
	"Feb",
	"Mar",
	"Apr",
	"May",
	"Jun",
	"Jul",
	"Aug",
	"Sep",
	"Oct",
	"Nov",
	"Dec",
];

function formatWeekLabel(weekStart: Date, weekEnd: Date): string {
	const lastDay = new Date(weekEnd.getTime() - 86_400_000);
	const sameMonth = weekStart.getMonth() === lastDay.getMonth();
	const start = `${MONTH_LABELS[weekStart.getMonth()]} ${weekStart.getDate()}`;
	const end = sameMonth
		? `${lastDay.getDate()}`
		: `${MONTH_LABELS[lastDay.getMonth()]} ${lastDay.getDate()}`;
	return `${start}–${end}`;
}

/**
 * Intensity data for the P2 chart teaser (Mon–Sun), current week by default.
 * Free tier can only ever request the current week (weekOffset forced to 0
 * server-side); Plus can page up to MAX_WEEKS_BACK weeks into history.
 *
 * `withDetail` adds each day with moments a `detail`: how many, the top domain
 * and emotion, and how the day ended. Opt-in.
 */
export const getWeekIntensity = query({
	args: {
		now: queryNowArg,
		weekOffset: v.optional(v.number()),
		withDetail: v.optional(v.boolean()),
	},
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		const premium = await hasPremium(ctx, profile);

		const rawOffset = args.weekOffset ?? 0;
		const requestedOffset = Number.isFinite(rawOffset)
			? Math.trunc(rawOffset)
			: 0;
		const weekOffset = premium
			? Math.max(-MAX_WEEKS_BACK, Math.min(0, requestedOffset))
			: 0;

		const now = clientNow(args.now);
		const dayOfWeek = (new Date(now).getDay() + 6) % 7;
		const currentWeekStart = new Date(now - dayOfWeek * 86_400_000);
		currentWeekStart.setHours(0, 0, 0, 0);
		const weekStart = new Date(
			currentWeekStart.getTime() + weekOffset * 7 * 86_400_000
		);
		const weekEnd = new Date(weekStart.getTime() + 7 * 86_400_000);

		const read = await ctx.db
			.query("emotional_metadata")
			.withIndex("by_profile_createdAt", (q) =>
				q
					.eq("emotionalProfileId", profile._id)
					.gte("createdAt", weekStart.getTime())
					.lt("createdAt", weekEnd.getTime())
			)
			.take(WEEK_MAX_MOMENTS + 1);
		const metadata = read.slice(0, WEEK_MAX_MOMENTS);
		const dayIndexOf = (createdAt: number) =>
			(new Date(createdAt).getDay() + 6) % 7;

		const DAY_LABELS = ["M", "T", "W", "T", "F", "S", "S"] as const;
		const DAY_NAMES = [
			"Monday",
			"Tuesday",
			"Wednesday",
			"Thursday",
			"Friday",
			"Saturday",
			"Sunday",
		];
		const buckets: number[][] = [[], [], [], [], [], [], []];
		const moments: (typeof metadata)[] = [[], [], [], [], [], [], []];

		for (const m of metadata) {
			const idx = dayIndexOf(m.createdAt);
			buckets[idx].push(m.intensity);
			moments[idx].push(m);
		}

		const lastKept = metadata.at(-1);
		const firstLeft = read.at(WEEK_MAX_MOMENTS);
		const partialDay =
			lastKept &&
			firstLeft &&
			dayIndexOf(firstLeft.createdAt) === dayIndexOf(lastKept.createdAt)
				? dayIndexOf(lastKept.createdAt)
				: -1;
		const details: (DayDetail | undefined)[] = args.withDetail
			? await Promise.all(
					moments.map(async (dayMoments, i) => {
						const last = dayMoments.at(-1);
						if (last === undefined || i === partialDay) {
							return;
						}
						const session = await ctx.db.get("sessions", last.sessionId);
						return dayDetail(dayMoments, session?.postSessionMood ?? null);
					})
				)
			: [];

		const todayIdx = weekOffset === 0 ? (new Date(now).getDay() + 6) % 7 : -1;

		const days = DAY_LABELS.map((label, i) => {
			const vals = buckets[i];
			const avg =
				vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
			const detail = details[i];
			return {
				dayName: DAY_NAMES[i],
				...(detail ? { detail } : {}),
				intensity: avg,
				isToday: i === todayIdx,
				label,
			};
		});

		const peakIdx = days.reduce<number | null>((best, d, i) => {
			if (d.intensity === null) {
				return best;
			}
			if (best === null) {
				return i;
			}
			return (days[i].intensity ?? 0) > (days[best].intensity ?? 0) ? i : best;
		}, null);

		return {
			days,
			hasData: days.some((d) => d.intensity !== null),
			isEarliestWeek: weekOffset <= -MAX_WEEKS_BACK,
			peakDay: peakIdx === null ? null : days[peakIdx].dayName,
			premiumRequired: !premium,
			weekLabel:
				weekOffset === 0 ? "This week" : formatWeekLabel(weekStart, weekEnd),
			weekOffset,
		};
	},
	returns: v.object({
		days: v.array(
			v.object({
				dayName: v.string(),
				detail: v.optional(dayDetailValidator),
				intensity: v.union(v.number(), v.null()),
				isToday: v.boolean(),
				label: v.string(),
			})
		),
		hasData: v.boolean(),
		isEarliestWeek: v.boolean(),
		peakDay: v.union(v.string(), v.null()),
		premiumRequired: v.boolean(),
		weekLabel: v.string(),
		weekOffset: v.number(),
	}),
});

/**
 * Record intent-only waitlist interest for a premium insight teaser. Idempotent
 * per profile+feature.
 * @deprecated No current client calls it: the RevenueCat paywall replaced the
 * waitlist teaser.
 */
// DEPRECATED(remove-after: app >= first version with the RevenueCat paywall): old builds' insight
// teaser still joins the waitlist here.
export const joinInsightWaitlist = mutation({
	args: { feature: insightFeatureValidator },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);

		const existing = await ctx.db
			.query("insight_waitlist")
			.withIndex("by_profile_feature", (q) =>
				q.eq("emotionalProfileId", profile._id).eq("feature", args.feature)
			)
			.unique();

		if (existing) {
			return { alreadyJoined: true };
		}

		await ctx.db.insert("insight_waitlist", {
			emotionalProfileId: profile._id,
			feature: args.feature,
			joinedAt: Date.now(),
		});
		return { alreadyJoined: false };
	},
	returns: v.object({ alreadyJoined: v.boolean() }),
});

/**
 * Features the authenticated profile has already joined the waitlist for.
 * @deprecated No current client calls it: the RevenueCat paywall replaced the
 * waitlist teaser.
 */
// DEPRECATED(remove-after: app >= first version with the RevenueCat paywall): old builds' insight
// teaser still reads it.
export const listInsightWaitlist = query({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);
		const rows = await ctx.db
			.query("insight_waitlist")
			.withIndex("by_profile_feature", (q) =>
				q.eq("emotionalProfileId", profile._id)
			)
			.take(20);
		return rows.map((r) => r.feature);
	},
	returns: v.array(insightFeatureValidator),
});

/**
 * Update displayName. Max 30 chars. Emoji and symbols allowed.
 */
export const updateDisplayName = mutation({
	args: { displayName: v.string() },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);

		const validated = validateDisplayName(args.displayName);
		if (!validated.ok) {
			throw new Error(validated.message);
		}
		const { trimmed } = validated;

		const prefs = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profile._id))
			.unique();
		if (!prefs) {
			throw new Error("Preferences not found");
		}

		await ctx.db.patch("preferences", prefs._id, {
			displayName: trimmed,
			preferredName: undefined,
		});
		return null;
	},
	returns: v.null(),
});
