import { v } from "convex/values";
import { query } from "../_generated/server";
import { requireAuth } from "../lib/auth";
import { clientNow, queryNowArg } from "../lib/queryClock";

export const USUAL_WINDOW_DAYS = 28;

export const MIN_USUAL_DAYS = 7;

export const USUAL_MAX_MOMENTS = 1200;

export function quantile(sorted: readonly number[], p: number): number {
	if (sorted.length === 0) {
		throw new Error("quantile of an empty list");
	}
	const rank = (sorted.length - 1) * p;
	const lo = Math.floor(rank);
	const hi = Math.ceil(rank);
	return sorted[lo] + (sorted[hi] - sorted[lo]) * (rank - lo);
}

/**
 * Local midnight of the day `ms` falls on: the runtime's day, which is UTC on
 * Convex, not the user's.
 */
function startOfLocalDay(ms: number): number {
	const d = new Date(ms);
	d.setHours(0, 0, 0, 0);
	return d.getTime();
}

export function usualWindowStart(now: number): number {
	const d = new Date(startOfLocalDay(now));
	d.setDate(d.getDate() - (USUAL_WINDOW_DAYS - 1));
	return d.getTime();
}

export function wholeDays<T extends { createdAt: number }>(
	newestFirst: readonly T[],
	cap: number
): readonly T[] {
	const oldest = newestFirst.at(-1);
	if (newestFirst.length < cap || oldest === undefined) {
		return newestFirst;
	}
	const cut = startOfLocalDay(oldest.createdAt);
	return newestFirst.filter((m) => startOfLocalDay(m.createdAt) !== cut);
}

export interface UsualBand {
	/** Days with moments the band is drawn from. */
	days: number;
	/** Top of the band: the 75th percentile of day averages. */
	high: number;
	/** Bottom of the band: the 25th percentile of day averages. */
	low: number;
	/** The usual line: the median day average. */
	median: number;
}

export function usualBand(
	moments: readonly { createdAt: number; intensity: number }[]
): UsualBand | null {
	const byDay = new Map<number, { sum: number; count: number }>();
	for (const m of moments) {
		const day = startOfLocalDay(m.createdAt);
		const acc = byDay.get(day) ?? { count: 0, sum: 0 };
		acc.sum += m.intensity;
		acc.count += 1;
		byDay.set(day, acc);
	}
	if (byDay.size < MIN_USUAL_DAYS) {
		return null;
	}
	const averages = [...byDay.values()]
		.map(({ sum, count }) => sum / count)
		.sort((a, b) => a - b);
	return {
		days: averages.length,
		high: quantile(averages, 0.75),
		low: quantile(averages, 0.25),
		median: quantile(averages, 0.5),
	};
}

/**
 * The signed-in user's usual band over the last four weeks, or null when
 * there isn't enough to say what's usual yet (see `MIN_USUAL_DAYS`).
 *
 * Time: a query can't read the clock (Convex reruns it only when its rows
 * change), so the window ends at the client's `now`, which it moves at (UTC)
 * midnight; `getWeekIntensity` takes the same `now`, so the two move together.
 * A build that sends none keeps the old frozen clock, whose edge may lag a day.
 */
export const getUsualBand = query({
	args: { now: queryNowArg },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		const moments = await ctx.db
			.query("emotional_metadata")
			.withIndex("by_profile_createdAt", (q) =>
				q
					.eq("emotionalProfileId", profile._id)
					.gte("createdAt", usualWindowStart(clientNow(args.now)))
			)
			.order("desc")
			.take(USUAL_MAX_MOMENTS);
		return usualBand(wholeDays(moments, USUAL_MAX_MOMENTS));
	},
	returns: v.union(
		v.null(),
		v.object({
			days: v.number(),
			high: v.number(),
			low: v.number(),
			median: v.number(),
		})
	),
});
