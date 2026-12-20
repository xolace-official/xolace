import { defineTable } from "convex/server";
import { v } from "convex/values";
import { activityActionTypeValidator } from "../lib/validators";

export const streaksTables = {
	activity_log: defineTable({
		actionType: activityActionTypeValidator,
		count: v.number(),
		createdAt: v.number(),
		dayKey: v.string(),
		emotionalProfileId: v.id("emotional_profiles"),
		updatedAt: v.number(),
	}).index("by_emotionalProfileId_and_dayKey_and_actionType", [
		"emotionalProfileId",
		"dayKey",
		"actionType",
	]),

	frozen_days: defineTable({
		createdAt: v.number(),
		dayKey: v.string(),
		emotionalProfileId: v.id("emotional_profiles"),
	}).index("by_emotionalProfileId_and_dayKey", [
		"emotionalProfileId",
		"dayKey",
	]),
};
