import { defineTable } from "convex/server";
import { v } from "convex/values";

export const keptQuestionsTables = {
	/**
	 * The question a person chose to come back to, one each. The row goes when they
	 * answer it, let it go, keep another, or it lapses.
	 */
	kept_questions: defineTable({
		emotionalProfileId: v.id("emotional_profiles"),
		expiresAt: v.number(),
		keptAt: v.number(),
		questionId: v.id("opening_questions"),
		/** They asked for one reminder: when it goes. Unset, there is none. */
		remindAt: v.optional(v.number()),
		/** The reflection it was offered after. Deleting that deletes this. */
		sessionId: v.id("sessions"),
	})
		.index("by_emotionalProfileId", ["emotionalProfileId"])
		.index("by_sessionId", ["sessionId"]),
};
