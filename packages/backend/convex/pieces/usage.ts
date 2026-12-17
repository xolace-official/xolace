/**
 * Pieces made and failed, counted per UTC day (#1004), for staff's piece
 * usage. A made piece adds to its day and its maker's tier when it was
 * charged (`making.settle`); a failed one adds to its day and kind
 * (`making.failWithoutStarting`). Refusals are counted apart, in
 * ./refusals. Nothing here keeps the maker, the piece or its words, so
 * reading a day never scans `pieces`. Counts start when this shipped;
 * earlier days read as zero.
 *
 * One row per day and tier: at most `MAKING_SLOTS` pieces settle at once,
 * so the few conflicts it causes just retry.
 */
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { getTier, type PremiumTier } from "../lib/premium";
import { utcDayOf } from "./refusals";
import type { PieceFailure } from "./validators";

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const TIERS: PremiumTier[] = ["free", "plus"];
/** Every kind of failure, in the order staff read them. */
const FAILURE_KINDS: PieceFailure[] = [
	"provider",
	"timeout",
	"storage",
	"swept",
];

/** `count` UTC days ending with `now`'s, newest first, as `YYYY-MM-DD`. */
export const daysBack = (now: number, count: number): string[] =>
	Array.from({ length: count }, (_, i) => utcDayOf(now - i * MS_PER_DAY));

/**
 * Counts one piece just charged `credits` for, on `now`'s UTC day and its
 * maker's tier now: its requested length (what ElevenLabs bills) and how
 * long it came back.
 */
export async function countMade(
	ctx: MutationCtx,
	piece: Pick<Doc<"pieces">, "emotionalProfileId" | "lengthS">,
	{ credits, madeMs, now }: { credits: number; madeMs: number; now: number }
): Promise<void> {
	const profile = await ctx.db.get(
		"emotional_profiles",
		piece.emotionalProfileId
	);
	const tier = profile ? (await getTier(ctx, profile)).tier : "free";
	const day = utcDayOf(now);
	const row = await ctx.db
		.query("piece_usage_days")
		.withIndex("by_day_and_tier", (q) => q.eq("day", day).eq("tier", tier))
		.unique();
	const next = {
		credits: (row?.credits ?? 0) + credits,
		madeMs: (row?.madeMs ?? 0) + Math.max(0, madeMs),
		pieces: (row?.pieces ?? 0) + 1,
		requestedSeconds: (row?.requestedSeconds ?? 0) + piece.lengthS,
	};
	if (row) {
		await ctx.db.patch("piece_usage_days", row._id, next);
	} else {
		await ctx.db.insert("piece_usage_days", { ...next, day, tier });
	}
}

/** Counts one piece that failed as `kind` on `now`'s UTC day. */
export async function countFailure(
	ctx: MutationCtx,
	kind: PieceFailure,
	now: number
): Promise<void> {
	const day = utcDayOf(now);
	const row = await ctx.db
		.query("piece_failure_days")
		.withIndex("by_day_and_kind", (q) => q.eq("day", day).eq("kind", kind))
		.unique();
	if (row) {
		await ctx.db.patch("piece_failure_days", row._id, { count: row.count + 1 });
	} else {
		await ctx.db.insert("piece_failure_days", { count: 1, day, kind });
	}
}

export interface DayUsage {
	credits: number;
	day: string;
	madeMs: number;
	pieces: number;
	requestedSeconds: number;
	tier: PremiumTier;
}

/**
 * Pieces made on each of `days` (newest first), free then Plus for each,
 * zero where none were. One indexed range read.
 */
export async function usageOn(
	ctx: QueryCtx,
	days: string[]
): Promise<DayUsage[]> {
	const oldest = days.at(-1);
	if (oldest === undefined) {
		return [];
	}
	const rows = await ctx.db
		.query("piece_usage_days")
		.withIndex("by_day_and_tier", (q) => q.gte("day", oldest))
		.take(days.length * TIERS.length);
	return days.flatMap((day) =>
		TIERS.map((tier) => {
			const row = rows.find((r) => r.day === day && r.tier === tier);
			return {
				credits: row?.credits ?? 0,
				day,
				madeMs: row?.madeMs ?? 0,
				pieces: row?.pieces ?? 0,
				requestedSeconds: row?.requestedSeconds ?? 0,
				tier,
			};
		})
	);
}

/**
 * Failures on each of `days` (newest first) by kind, zero where none. One
 * indexed range read.
 */
export async function failuresOn(
	ctx: QueryCtx,
	days: string[]
): Promise<({ day: string } & Record<PieceFailure, number>)[]> {
	const oldest = days.at(-1);
	if (oldest === undefined) {
		return [];
	}
	const rows = await ctx.db
		.query("piece_failure_days")
		.withIndex("by_day_and_kind", (q) => q.gte("day", oldest))
		.take(days.length * FAILURE_KINDS.length);
	return days.map((day) => {
		const counts = { provider: 0, storage: 0, swept: 0, timeout: 0 };
		for (const row of rows) {
			if (row.day === day) {
				counts[row.kind] += row.count;
			}
		}
		return { day, ...counts };
	});
}
