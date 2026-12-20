import { defineTable } from "convex/server";
import { v } from "convex/values";

export const adminTables = {
	admin_audit_log: defineTable({
		action: v.union(
			v.literal("outreach_viewed"),
			v.literal("letter_viewed"),
			v.literal("memory_viewed"),
			v.literal("memory_backfill_planned"),
			v.literal("memory_backfill_started"),
			v.literal("memory_backfill_paused"),
			v.literal("memory_backfill_resumed")
		),
		adminClerkUserId: v.string(),
		at: v.number(),
		backfillId: v.optional(v.id("memory_backfills")),
		letterReviewId: v.optional(v.id("letter_reviews")),
		targetClerkUserId: v.optional(v.string()),
	})
		.index("by_target", ["targetClerkUserId", "at"])
		.index("by_admin", ["adminClerkUserId", "at"])
		.index("by_action_at", ["action", "at"])
		.index("by_action_target", ["action", "targetClerkUserId"]),

	search_index_jobs: defineTable({
		index: v.union(v.literal("exercises"), v.literal("xolacers")),
		jobId: v.id("_scheduled_functions"),
		startedBy: v.string(),
		startedByName: v.string(),
	}).index("by_index", ["index"]),
};
