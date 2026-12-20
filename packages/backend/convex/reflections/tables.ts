import { defineTable } from "convex/server";
import { v } from "convex/values";

export const reflectionsTables = {
	reflection_author_claims: defineTable({
		authorTag: v.string(),
		displayText: v.string(),
	}).index("by_displayText_and_authorTag", ["displayText", "authorTag"]),

	// Required by App Store Guideline 1.2 (UGC moderation mechanism).
	reflection_reports: defineTable({
		createdAt: v.number(),
		reason: v.union(
			v.literal("offensive"),
			v.literal("self_harm"),
			v.literal("spam"),
			v.literal("other")
		),
		reflectionId: v.id("reflections"),
		reporterProfileId: v.id("emotional_profiles"),
	})
		.index("by_reflection", ["reflectionId"])
		.index("by_profile_reflection", ["reporterProfileId", "reflectionId"]),

	reflection_resonances: defineTable({
		createdAt: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),
		reflectionId: v.id("reflections"),
	})
		.index("by_profile_reflection", ["emotionalProfileId", "reflectionId"])
		.index("by_reflection", ["reflectionId"]),

	reflections: defineTable({
		addedAt: v.number(),
		authorTag: v.optional(v.string()),
		displayText: v.string(),

		granularLabel: v.optional(v.string()),

		intensity: v.number(),

		isSeed: v.boolean(),

		primaryEmotion: v.string(),

		resonanceCount: v.number(),

		status: v.union(
			v.literal("active"),
			v.literal("flagged"),
			v.literal("removed")
		),

		thematicTags: v.array(v.string()),
	})
		.index("by_emotion", ["primaryEmotion", "status"])

		.index("by_granular", ["granularLabel", "status"])

		.index("by_resonance", ["status", "resonanceCount"])

		.index("by_status", ["status", "addedAt"])

		.index("by_seed_displayText", ["isSeed", "displayText"]),
};
