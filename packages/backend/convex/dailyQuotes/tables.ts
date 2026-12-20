import { defineTable } from "convex/server";
import { v } from "convex/values";

export const dailyQuotesTables = {
	daily_quote_pushes: defineTable({
		dueAt: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),
		ignored: v.number(),
		lastOutreachId: v.optional(v.id("outreach")),
		lastQuoteId: v.optional(v.id("daily_quotes")),
		lastSentAt: v.optional(v.number()),
	})
		.index("by_profile", ["emotionalProfileId"])
		.index("by_due", ["dueAt"]),

	daily_quotes: defineTable({
		createdAt: v.number(),

		date: v.string(),
		emotionalProfileId: v.id("emotional_profiles"),

		isPremium: v.boolean(),

		keptBackground: v.optional(v.string()),

		openedAt: v.optional(v.number()),

		// DEPRECATED(remove-after: app >= 1.10.0): the "not_today" literal only —
		// #303 ships no control for it, so no client writes it any more. Narrowing
		// the union NOW makes an old binary's react({reaction:"not_today"}) fail
		// argument validation: the button breaks visibly, it does not degrade. The
		// 9 existing rows stay; the toggle renders off and the first tap overwrites.
		reaction: v.optional(
			v.union(v.literal("resonates"), v.literal("not_today"))
		),
		repliedAt: v.optional(v.number()),

		reply: v.optional(v.string()),

		replyModeration: v.optional(
			v.object({
				categories: v.array(v.string()),
				checkedAt: v.number(),
				flagged: v.boolean(),
				unavailable: v.optional(v.boolean()),
			})
		),

		savedAt: v.optional(v.number()),

		sessionContextIds: v.optional(v.array(v.id("sessions"))),

		text: v.string(),

		title: v.optional(v.string()),

		type: v.union(v.literal("session"), v.literal("curated")),
	})
		.index("by_profile_date", ["emotionalProfileId", "date"])

		.index("by_profile_date_type", ["emotionalProfileId", "date", "type"])

		.index("by_profile_saved", ["emotionalProfileId", "savedAt"]),
};
