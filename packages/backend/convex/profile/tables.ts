import { defineTable } from "convex/server";
import { v } from "convex/values";
import { insightFeatureValidator } from "../lib/validators";

export const profileTables = {
	insight_waitlist: defineTable({
		emotionalProfileId: v.id("emotional_profiles"),
		feature: insightFeatureValidator,
		joinedAt: v.number(),
	}).index("by_profile_feature", ["emotionalProfileId", "feature"]),
};
