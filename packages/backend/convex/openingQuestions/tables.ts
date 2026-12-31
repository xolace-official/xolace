import { defineTable } from "convex/server";
import { v } from "convex/values";
import { openingTimeValidator, openingTopicValidator } from "./validators";

export const openingQuestionsTables = {
	/**
	 * When a person last saw each question, so it isn't repeated too soon. Which
	 * questions they saw can say what they told onboarding: no event or admin
	 * view carries it, and a row goes once it no longer holds a question back.
	 */
	opening_question_views: defineTable({
		emotionalProfileId: v.id("emotional_profiles"),
		/** It was their one question with a topic. Staff can change the question's own. */
		hadTopic: v.optional(v.literal(true)),
		questionId: v.id("opening_questions"),
		shownAt: v.number(),
	})
		.index("by_emotionalProfileId_and_questionId", [
			"emotionalProfileId",
			"questionId",
		])
		.index("by_emotionalProfileId_and_shownAt", [
			"emotionalProfileId",
			"shownAt",
		]),

	/**
	 * The opening questions Xolace picks from, edited in admin. A reflection keeps
	 * its own copy of the words it showed (`sessions.opening`), so an edit here
	 * never reaches one.
	 */
	opening_questions: defineTable({
		active: v.boolean(),
		/**
		 * One to keep at the end of a reflection (`keptQuestions/offer.ts`), never picked
		 * as an ordinary one. It has no time or topic: it waits until they come back.
		 */
		comeBack: v.optional(v.literal(true)),
		/** The Clerk id of the staff member who last saved it. */
		editedBy: v.string(),
		text: v.string(),
		/** Absent: it suits any time. */
		timeOfDay: v.optional(openingTimeValidator),
		/** Absent: it suits anyone. One with a topic is never picked as a general one. */
		topic: v.optional(openingTopicValidator),
		updatedAt: v.number(),
	})
		.index("by_active_and_topic_and_timeOfDay", [
			"active",
			"topic",
			"timeOfDay",
		])
		.index("by_comeBack_and_active", ["comeBack", "active"]),
};
