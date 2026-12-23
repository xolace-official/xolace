import { defineTable } from "convex/server";
import { v } from "convex/values";

export const notificationsTables = {
	notification_log: defineTable({
		content: v.string(),
		createdAt: v.number(),

		delivered: v.boolean(),
		emotionalProfileId: v.id("emotional_profiles"),

		generatedBy: v.optional(
			v.union(
				v.literal("haiku_personalized"),
				v.literal("template_cold_start"),
				v.literal("template_fallback")
			)
		),

		landed: v.optional(
			v.union(
				v.literal("felt_right"),
				v.literal("too_much"),
				v.literal("not_enough")
			)
		),

		outreachId: v.optional(v.id("outreach")),

		patternContextUsed: v.optional(v.boolean()),

		reachUsed: v.optional(
			v.union(v.literal("warm"), v.literal("direct"), v.literal("quiet"))
		),

		resultedInSession: v.optional(v.boolean()),

		scheduledFor: v.number(),
		sentAt: v.optional(v.number()),

		suppressedReason: v.optional(
			v.union(
				v.literal("rate_limit"),
				v.literal("user_inactive"),
				v.literal("escalation_active")
			)
		),

		triggerReason: v.string(),

		type: v.union(
			v.literal("gentle_return"),
			v.literal("pattern_nudge"),
			v.literal("milestone"),
			v.literal("affirmation"),
			v.literal("follow_up"),
			v.literal("kindling_ready"),
			v.literal("streak_milestone"),
			v.literal("domain_unlock"),
			v.literal("achievement"),
			v.literal("daily_quote")
		),
	})
		.index("by_profile", ["emotionalProfileId", "sentAt"])

		.index("by_type", ["type", "resultedInSession"])

		.index("by_schedule", ["delivered", "scheduledFor"])

		.index("by_profile_and_reach", ["emotionalProfileId", "reachUsed"]),

	// The push component stores exactly one token per recipient key.
	push_devices: defineTable({
		// Its build draws a kit item on a check-in's next step (#1252), as it
		// last registered. Absent on older builds, whose pushes never hint at one.
		canShowKitItem: v.optional(v.literal(true)),
		emotionalProfileId: v.id("emotional_profiles"),
		expoPushToken: v.string(),
		historyWatch: v.optional(
			v.object({ fingerprint: v.string(), since: v.number() })
		),
		lastRegisteredAt: v.number(),
		retiringSince: v.optional(v.number()),
	})
		.index("by_profile_live", [
			"emotionalProfileId",
			"retiringSince",
			"lastRegisteredAt",
		])
		.index("by_token", ["expoPushToken"]),
};
