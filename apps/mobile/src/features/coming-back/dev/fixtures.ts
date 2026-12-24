import type { Id } from "@xolace/backend/dataModel";
import type {
	Items,
	MonthEvent,
	Outcomes,
	WaitingCard,
} from "@/features/coming-back/coming-back-model";
import { NO_OUTCOMES } from "@/features/coming-back/coming-back-model";
import type { CheckInTier } from "@/features/coming-back/copy";

export const FIXTURE_NAME = "Ama";
const TUESDAY = new Date(2026, 10, 17, 21).getTime();
const FIXTURE_STREAK = 12;

/** A check-in asking about a tool they said helped (#1104), as the server sends it. */
export const FIXTURE_TOOL_ANCHOR: NonNullable<WaitingCard["anchor"]> = {
	answers: [
		{ answer: "helped", label: "It helped", response: "lighter" },
		{ answer: "a_little", label: "A little", response: "lighter" },
		{ answer: "not_this_time", label: "Not this time", response: "still_here" },
		{ answer: "heavier", label: "Felt worse after", response: "heavier" },
		{
			answer: "didnt_get_to_it",
			label: "Didn't get to it",
			response: "still_here",
		},
	],
	kind: "tool",
	question:
		"On Tuesday a walk round the block helped. Did it help this time, and how is it sitting now?",
};

/** A check-in asking about someone they told Xolace about (#1106), as the server sends it. */
export const FIXTURE_TOLD_ANCHOR: NonNullable<WaitingCard["anchor"]> = {
	answers: [
		{ answer: "better", label: "Better", response: "lighter" },
		{
			answer: "about_the_same",
			label: "About the same",
			response: "still_here",
		},
		{ answer: "harder", label: "Harder", response: "heavier" },
	],
	kind: "told_item",
	question: "How are things feeling with Jade since?",
};

/** A follow-up anchored on an upcoming event they told Xolace about, asked ahead of it (#1107). */
export const FIXTURE_EVENT_BEFORE_ANCHOR: NonNullable<WaitingCard["anchor"]> = {
	answers: [
		{ answer: "steady_enough", label: "Steady enough", response: "lighter" },
		{ answer: "nervous", label: "Nervous", response: "still_here" },
		{ answer: "dreading_it", label: "Dreading it", response: "heavier" },
		{ answer: "moved", label: "It got moved" },
	],
	date: "2026-11-19",
	kind: "event",
	question:
		"Thursday's interview is getting close. How are you feeling about it?",
};

/** The same follow-up once the event's day is over where they are (#1107). */
export const FIXTURE_EVENT_AFTER_ANCHOR: NonNullable<WaitingCard["anchor"]> = {
	answers: [
		{ answer: "went_well", label: "It went well", response: "lighter" },
		{ answer: "mixed", label: "Mixed", response: "still_here" },
		{ answer: "was_hard", label: "It was hard", response: "heavier" },
		{ answer: "moved", label: "It got moved" },
	],
	date: "2026-11-19",
	kind: "event",
	question: "How did the interview go?",
};

/** The before follow-up once It got moved put the event on another day (#1111). */
export const FIXTURE_EVENT_MOVED_ANCHOR: NonNullable<WaitingCard["anchor"]> = {
	...FIXTURE_EVENT_BEFORE_ANCHOR,
	date: "2026-11-24",
	question: "How are you feeling about your job interview, now it's moved?",
};

export const fixtureCard = (
	tier: CheckInTier = "standard",
	anchor?: WaitingCard["anchor"]
): WaitingCard => ({
	_id: "fixture_card" as Id<"follow_up_cards">,
	...(anchor ? { anchor } : {}),
	cardText:
		tier === "acute"
			? "Tuesday night was a lot. How are you doing today?"
			: "On Tuesday, work wouldn’t leave your head. How is it sitting now?",
	createdAt: TUESDAY,
	escalationDerived: false,
	shown: false,
	tier,
});

export const FIXTURE_EVENT: MonthEvent = {
	_creationTime: 0,
	_id: "fixture_event" as Id<"monthlyEvents">,
	body: "All month, people are talking about the kind of heavy that hides behind “I’m fine”. You don’t have to tell anyone else. Saying it here counts.",
	endDate: "2026-11-30",
	linkUrl: "https://example.com/article",
	priority: 0,
	sessionPrompt: "What have you been carrying that nobody asks about?",
	slug: "fixture-november",
	startDate: "2026-11-01",
	title: "The weight we don’t say out loud",
};

export const fixtureItems = (
	over: Partial<Items> & { tier?: CheckInTier } = {}
): Items => {
	const { tier, ...rest } = over;
	return {
		card: fixtureCard(tier),
		day: "Tuesday",
		event: FIXTURE_EVENT,
		freeze: { days: 2, streak: FIXTURE_STREAK },
		...rest,
	};
};

export const LIGHTER_DONE: Outcomes = {
	...NO_OUTCOMES,
	answer: "lighter",
	ckDone: true,
};
