import { v } from "convex/values";
import type { MutationCtx } from "../_generated/server";
import { internalMutation } from "../_generated/server";
import {
	COHORT_EMOTIONS,
	type CohortEmotion,
	isCohortMatch,
	WEEK_MS,
	weekStartUtc,
} from "../lib/cohortCard";

const SCAN_CAP = 8000;

export async function computeCohortCounts(
	ctx: MutationCtx,
	args: { weekOf?: number }
) {
	const weekStart =
		args.weekOf === undefined
			? weekStartUtc(Date.now()) - WEEK_MS
			: weekStartUtc(args.weekOf);
	const weekEnd = weekStart + WEEK_MS;

	const rows = await ctx.db
		.query("emotional_metadata")
		.withIndex("by_createdAt", (q) =>
			q.gte("createdAt", weekStart).lt("createdAt", weekEnd)
		)
		.take(SCAN_CAP + 1);

	if (rows.length > SCAN_CAP) {
		console.error(
			"[cohortCounts] week scan hit SCAN_CAP — no row written. " +
				"Rewrite as a batched fold before trusting these numbers.",
			{ cap: SCAN_CAP, weekStart }
		);
		return { counts: {}, saturated: true, scanned: rows.length, weekStart };
	}

	const campers = new Map<CohortEmotion, Set<string>>(
		COHORT_EMOTIONS.map((e) => [e, new Set<string>()])
	);

	for (const row of rows) {
		for (const [emotion, ids] of campers) {
			if (isCohortMatch(row, emotion)) {
				ids.add(row.emotionalProfileId);
			}
		}
	}

	const counts: Record<string, number> = {};
	for (const [emotion, set] of campers) {
		counts[emotion] = set.size;
	}

	const existing = await ctx.db
		.query("cohort_weekly_counts")
		.withIndex("by_weekStart", (q) => q.eq("weekStart", weekStart))
		.unique();

	const doc = { computedAt: Date.now(), counts, weekEnd, weekStart };
	if (existing) {
		await ctx.db.replace("cohort_weekly_counts", existing._id, doc);
	} else {
		await ctx.db.insert("cohort_weekly_counts", doc);
	}

	console.log("[cohortCounts] week counted.", {
		counts,
		scanned: rows.length,
		weekStart,
	});

	return { counts, saturated: false, scanned: rows.length, weekStart };
}

export const compute = internalMutation({
	args: {
		weekOf: v.optional(v.number()),
	},
	handler: computeCohortCounts,
	returns: v.object({
		counts: v.record(v.string(), v.number()),
		saturated: v.boolean(),
		scanned: v.number(),
		weekStart: v.number(),
	}),
});
