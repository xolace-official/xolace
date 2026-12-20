import { defineTable } from "convex/server";
import { v } from "convex/values";

export const monthlyEventsTables = {
	monthly_event_states: defineTable({
		carryUntil: v.optional(v.number()),
		choice: v.union(
			v.literal("read"),
			v.literal("passed"),
			v.literal("written")
		),
		chosenAt: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),
		eventId: v.id("monthlyEvents"),
	})
		.index("by_emotionalProfileId_and_eventId", [
			"emotionalProfileId",
			"eventId",
		])
		.index("by_emotionalProfileId_and_carryUntil", [
			"emotionalProfileId",
			"carryUntil",
		]),

	monthlyEvents: defineTable({
		body: v.string(),

		ctaLabel: v.optional(v.string()),
		ctaRoute: v.optional(v.string()),

		editedBy: v.optional(v.string()),
		endDate: v.string(),

		imageStorageId: v.optional(v.id("_storage")),

		imageUrl: v.optional(v.string()),

		linkUrl: v.optional(v.string()),

		priority: v.number(),

		sessionPrompt: v.optional(v.string()),
		slug: v.string(),

		startDate: v.string(),

		title: v.string(),
		updatedAt: v.optional(v.number()),
	})
		.index("by_slug", ["slug"])
		.index("by_priority", ["priority", "startDate"])
		.index("by_endDate", ["endDate"]),
};
