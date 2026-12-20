import { defineTable } from "convex/server";
import { v } from "convex/values";

export const talkDemoTables = {
	talk_demos: defineTable({
		emotionalProfileId: v.id("emotional_profiles"),
		endedBy: v.optional(v.union(v.literal("reply"), v.literal("safety"))),
		openedAt: v.number(),
		spokeAt: v.optional(v.number()),
	}).index("by_emotionalProfileId", ["emotionalProfileId"]),
};
