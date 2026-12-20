import { defineTable } from "convex/server";
import { v } from "convex/values";
import { milestoneDetailValidator } from "../streaks/milestones";

export const achievementsTables = {
	badge_art: defineTable({
		artKey: v.string(),
		sha256: v.string(),
		storageId: v.id("_storage"),
		thumbhash: v.string(),
		updatedAt: v.number(),
	}).index("by_artKey", ["artKey"]),

	spark_spends: defineTable({
		emotionalProfileId: v.id("emotional_profiles"),
		item: v.literal("streak_freeze"),
		sparks: v.number(),
		spentAt: v.number(),
	}).index("by_emotionalProfileId", ["emotionalProfileId"]),

	user_achievements: defineTable({
		achievementId: v.string(),
		earnedAt: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),
		milestone: v.optional(milestoneDetailValidator),
		pinnedAt: v.optional(v.number()),
		pushedAt: v.optional(v.number()),
		seenAt: v.optional(v.number()),
		source: v.union(v.literal("live"), v.literal("backfill")),
		sparks: v.number(),
	})
		.index("by_emotionalProfileId_and_achievementId", [
			"emotionalProfileId",
			"achievementId",
		])
		.index("by_emotionalProfileId_and_earnedAt", [
			"emotionalProfileId",
			"earnedAt",
		])
		.index("by_emotionalProfileId_and_source_and_seenAt_and_pushedAt", [
			"emotionalProfileId",
			"source",
			"seenAt",
			"pushedAt",
		]),
};
