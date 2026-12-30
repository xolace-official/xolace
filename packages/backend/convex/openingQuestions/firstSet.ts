import type { Infer } from "convex/values";
import type { openingTimeValidator, openingTopicValidator } from "./validators";

/**
 * The first set of opening questions, in the words the owner approved:
 * `admin.openingQuestions.loadFirstSet` adds them switched off, and each goes
 * live only when it is switched on in admin.
 *
 * Rules for any question, here or written in admin:
 * - NEVER INVITE SOMEONE TO DISCLOSE SUICIDE OR SELF-HARM, however gently: nothing
 *   about wanting it to stop, giving up, being gone, or what they can't go on with.
 *   Those words belong with crisis help, not with an opening question. And an
 *   entry the classifier refuses under one of these goes straight to help, with
 *   no second read to tell the question's words from theirs (`ai/readEntry.ts`).
 * - Don't put a feeling or an event in their mouth ("When did you start feeling
 *   invisible?"): the mirror tends to repeat what a question assumes.
 * - For a loss, health and identity, never name or hint at the topic.
 */
export const FIRST_SET: readonly {
	text: string;
	timeOfDay?: Infer<typeof openingTimeValidator>;
	topic?: Infer<typeof openingTopicValidator>;
}[] = [
	{ text: "What’s taking up the most room in your head?" },
	{ text: "Which moment from this week stands out?" },
	{ text: "What would you tell a friend about your week?" },
	{ text: "What’s been taking up your time lately?" },
	{ text: "What would you like a little more of right now?" },
	{ text: "Who have you been thinking about lately?" },
	{ text: "How has this week been compared with last week?" },
	{ text: "What song fits your mood right now?" },
	{ text: "What’s something small that stayed with you?" },
	{ text: "Is there something you’ve been meaning to say?" },

	{ text: "What’s on your mind as today begins?", timeOfDay: "morning" },
	{ text: "What is today asking of you?", timeOfDay: "morning" },
	{ text: "How are you feeling about today?", timeOfDay: "morning" },
	{ text: "How is today going, really?", timeOfDay: "afternoon" },
	{ text: "Where has most of your energy gone today?", timeOfDay: "afternoon" },
	{
		text: "What would you like from the rest of today?",
		timeOfDay: "afternoon",
	},
	{
		text: "If your mood were weather, what would it be?",
		timeOfDay: "afternoon",
	},
	{ text: "What would you like to say about today?", timeOfDay: "evening" },
	{ text: "How was today?", timeOfDay: "evening" },
	{ text: "Did anything surprise you today?", timeOfDay: "evening" },

	{ text: "What’s on your mind about work?", topic: "work" },
	{ text: "How have things been with work lately?", topic: "work" },
	{
		text: "How have things been with the people around you?",
		topic: "relationships",
	},
	{ text: "Who would you like to talk about?", topic: "relationships" },
	{ text: "What comes to mind when you think of family?", topic: "family" },
	{ text: "Who in your family would you like to talk about?", topic: "family" },
	{ text: "When does money come to mind most?", topic: "money" },
	{ text: "What would you like to spend more time on?", topic: "purpose" },
	{ text: "What is different now from a few months ago?", topic: "big_change" },
	{ text: "Where would you like to begin?", topic: "a_loss" },
	{ text: "How are you doing today?", topic: "health" },
	{ text: "What do you feel like writing about today?", topic: "identity" },
];
