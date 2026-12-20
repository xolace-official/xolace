import { defineTable } from "convex/server";
import { v } from "convex/values";

export const cohortTables = {
	// Materialized rather than counted live because Convex has no `.count()`.
	cohort_weekly_counts: defineTable({
		computedAt: v.number(),
		counts: v.record(v.string(), v.number()),
		weekEnd: v.number(),
		weekStart: v.number(),
	}).index("by_weekStart", ["weekStart"]),
};
