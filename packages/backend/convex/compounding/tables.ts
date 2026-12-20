import { defineTable } from "convex/server";
import { v } from "convex/values";
import { domainValidator } from "../lib/validators";

export const compoundingTables = {
	compounding_stretches: defineTable({
		anchorBaseline: v.number(),
		domain: domainValidator,
		emotionalProfileId: v.id("emotional_profiles"),
		endedAt: v.optional(v.number()),
		followUpStartedAt: v.optional(v.number()),
		startedAt: v.number(),
		upsellShownAt: v.optional(v.number()),
	})
		.index("by_emotionalProfileId_and_domain_and_startedAt", [
			"emotionalProfileId",
			"domain",
			"startedAt",
		])
		.index("by_emotionalProfileId_and_endedAt", [
			"emotionalProfileId",
			"endedAt",
		]),

	steadiness_insights: defineTable({
		citedSessionIds: v.array(v.id("sessions")),
		direction: v.optional(
			v.union(v.literal("lower"), v.literal("higher"), v.literal("none"))
		),
		domains: v.array(domainValidator),
		emotionalProfileId: v.id("emotional_profiles"),
		kind: v.union(
			v.literal("thread"),
			v.literal("crowding"),
			v.literal("say_vs_after"),
			v.literal("relief"),
			v.literal("absence"),
			// DEPRECATED(remove-after: no steadiness_insights row has these kinds): #525's
			// first build; never shown (insightsFor drops them), replaced by each profile's next run.
			v.literal("link"),
			v.literal("helped"),
			v.literal("then_now"),
			v.literal("shape")
		),
		oldestCitedAt: v.number(),
		runAt: v.number(),
		scoresAt: v.optional(v.array(v.number())),
		text: v.string(),
		writtenAt: v.number(),
	}).index("by_emotionalProfileId_and_oldestCitedAt", [
		"emotionalProfileId",
		"oldestCitedAt",
	]),
};
