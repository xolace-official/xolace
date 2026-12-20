import { defineTable } from "convex/server";
import { v } from "convex/values";

export const productFeedbackTables = {
	product_feedback: defineTable({
		context: v.object({
			appVersion: v.string(),
			buildNumber: v.optional(v.string()),
			channel: v.optional(v.string()),
			platform: v.string(),
			route: v.string(),
			themeName: v.string(),
			updateId: v.optional(v.string()),
		}),
		conversationId: v.optional(v.id("xolacer_conversations")),
		createdAt: v.number(),
		emotionalProfileId: v.optional(v.id("emotional_profiles")),
		kind: v.union(
			v.literal("bug"),
			v.literal("idea"),
			v.literal("concern"),
			v.literal("flag"),
			v.literal("general")
		),
		mayContact: v.optional(v.boolean()),
		messageId: v.optional(v.string()),
		reopenedAt: v.optional(v.number()),
		reopenedBy: v.optional(v.string()),
		resolvedAt: v.optional(v.number()),
		resolvedBy: v.optional(v.string()),
		status: v.optional(v.union(v.literal("new"), v.literal("resolved"))),
		subjectProfileId: v.optional(v.id("emotional_profiles")),
		text: v.string(),
	})
		.index("by_profile_and_created", ["emotionalProfileId", "createdAt"])
		.index("by_status_and_created", ["status", "createdAt"])
		.index("by_kind_and_status_and_created", ["kind", "status", "createdAt"]),
};
