import type { Infer } from "convex/values";
import type { openingTimeValidator, openingTopicValidator } from "./validators";

/**
 * The first set of opening questions, as drafts: `admin.openingQuestions.loadFirstSet`
 * adds them switched off, and each goes live only when the owner has approved
 * its words and switched it on.
 *
 * Rules for any question, here or written in admin:
 * - NEVER INVITE SOMEONE TO DISCLOSE SUICIDE OR SELF-HARM, however gently: nothing
 *   about wanting it to stop, giving up, being gone, or what they can't go on with.
 *   Those words belong with crisis help, not with an opening question.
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
	{ text: "What are you looking forward to, or not looking forward to?" },
	{ text: "What would you like a little more of right now?" },
	{ text: "Who have you been thinking about lately?" },
	{ text: "What’s different about this week?" },
	{ text: "How does your body feel right now?" },
	{ text: "What’s something small that stayed with you?" },
	{ text: "If your mood were weather, what would it be?" },
	{ text: "What would make this week a little easier?" },

	{
		text: "What was the first thing on your mind this morning?",
		timeOfDay: "morning",
	},
	{ text: "What is today asking of you?", timeOfDay: "morning" },
	{ text: "How did you wake up feeling?", timeOfDay: "morning" },
	{ text: "How is today going, really?", timeOfDay: "afternoon" },
	{
		text: "What has most of your energy gone to today?",
		timeOfDay: "afternoon",
	},
	{
		text: "What would you like from the rest of today?",
		timeOfDay: "afternoon",
	},
	{ text: "What part of today is still with you?", timeOfDay: "evening" },
	{
		text: "If today had a title, what would it be?",
		timeOfDay: "evening",
	},
	{ text: "What can wait until tomorrow?", timeOfDay: "evening" },

	{
		text: "What part of work do you think about when you’re not working?",
		topic: "work",
	},
	{ text: "What is a usual day at work like for you?", topic: "work" },
	{
		text: "How have things been lately with someone close to you?",
		topic: "relationships",
	},
	{
		text: "What would you like more of with the people close to you?",
		topic: "relationships",
	},
	{
		text: "Who in your family do you think about most these days?",
		topic: "family",
	},
	{
		text: "What is it like to be in your family right now?",
		topic: "family",
	},
	{ text: "When does money come to mind most?", topic: "money" },
	{
		text: "What would you like more of your days to be about?",
		topic: "purpose",
	},
	{
		text: "What is different now from a few months ago?",
		topic: "big_change",
	},
	{ text: "Where would you like to begin?", topic: "a_loss" },
	{ text: "How are you today, in your own words?", topic: "health" },
	{
		text: "What would you like some room for today?",
		topic: "identity",
	},
];
