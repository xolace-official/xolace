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
			v.literal("memory_backfill_resumed"),
			v.literal("kit_needs_retag"),
			v.literal("kit_enter"),
			v.literal("kit_withdraw"),
			v.literal("kit_delist"),
			v.literal("kit_relist"),
			v.literal("kit_report_dismiss"),
			v.literal("kit_report_uphold"),
			v.literal("kit_takedown"),
			v.literal("kit_item_takedown"),
			v.literal("kit_maker_pause"),
			v.literal("kit_maker_lift"),
			v.literal("announcement_published"),
			v.literal("announcement_edited"),
			v.literal("announcement_deleted"),
			v.literal("chat_evidence_viewed"),
			v.literal("chat_report_noted"),
			v.literal("chat_report_hide"),
			v.literal("chat_report_dismiss"),
			v.literal("chat_pause_lifted"),
			v.literal("chat_report_uphold"),
			v.literal("chat_report_warn"),
			v.literal("chat_report_restrict"),
			v.literal("chat_report_ban"),
			v.literal("chat_locked"),
			v.literal("chat_unlocked"),
			v.literal("chat_restriction_lifted"),
			v.literal("chat_ban_lifted")
		),
		adminClerkUserId: v.string(),
		announcementId: v.optional(v.id("chat_items")),
		at: v.number(),
		backfillId: v.optional(v.id("memory_backfills")),
		kitId: v.optional(v.id("kits")),
		/** A re-tag's need slugs, before and after (#1237), or a new version's (#1246). */
		kitNeeds: v.optional(
			v.object({ from: v.array(v.string()), to: v.array(v.string()) })
		),
		letterReviewId: v.optional(v.id("letter_reviews")),
		/** With `chat_evidence_viewed`: the page's own key for that one time it was opened. */
		openId: v.optional(v.string()),
		reportId: v.optional(v.id("moderation_reports")),
		targetClerkUserId: v.optional(v.string()),
	})
		.index("by_target", ["targetClerkUserId", "at"])
		.index("by_report_and_openId", ["reportId", "openId"])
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
