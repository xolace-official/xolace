import { defineTable } from "convex/server";
import { v } from "convex/values";

export const pathsTables = {
	path_steps: defineTable({
		actionType: v.string(),
		looseMatch: v.optional(v.boolean()),
		looseScore: v.optional(v.number()),
		order: v.number(),
		params: v.any(),
		pathId: v.id("paths"),
		pieceId: v.optional(v.id("pieces")),
		state: v.union(
			v.literal("pending"),
			v.literal("done"),
			v.literal("skipped")
		),
		why: v.string(),
		why_: v.optional(v.string()),
	}).index("by_path", ["pathId"]),

	paths: defineTable({
		completionTokens: v.optional(v.number()),
		emotionalProfileId: v.id("emotional_profiles"),
		emotionalProfileVersionId: v.optional(v.id("semantic_profiles")),
		generatedAt: v.number(),
		model: v.string(),
		modelVersion: v.string(),
		promptTokens: v.optional(v.number()),
		sessionId: v.id("sessions"),
		status: v.union(
			v.literal("active"),
			v.literal("replaced"),
			v.literal("dismissed"),
			v.literal("completed")
		),
	})
		.index("by_profile_and_status", ["emotionalProfileId", "status"])
		.index("by_session", ["sessionId"])
		.index("by_emotionalProfileId_and_generatedAt", [
			"emotionalProfileId",
			"generatedAt",
		]),
};
