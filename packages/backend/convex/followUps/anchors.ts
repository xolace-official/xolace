import { type Infer, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";

/**
 * What the rewrite may anchor a follow-up on, from what memory read in its
 * session. Widened, never narrowed, as anchors arrive.
 */
export const memoryAnchorKindValidator = v.union(
	v.literal("tool"),
	// A person or other thing they told Xolace in that session.
	v.literal("told_item"),
	// An upcoming event they told it, dated before the second nudge.
	v.literal("event")
);
export type MemoryAnchorKind = Infer<typeof memoryAnchorKindValidator>;

/** What a follow-up asks about: its mirror, or what memory anchored it on. */
export const anchorKindValidator = v.union(
	v.literal("mirror"),
	...memoryAnchorKindValidator.members
);
export type AnchorKind = Infer<typeof anchorKindValidator>;

/** Every answer an anchor may offer, by its key. */
export const anchorAnswerValidator = v.union(
	v.literal("lighter"),
	v.literal("still_here"),
	v.literal("heavier"),
	v.literal("processed"),
	// A tool's: whether the tool they said helped did so again.
	v.literal("helped"),
	v.literal("a_little"),
	v.literal("not_this_time"),
	v.literal("didnt_get_to_it"),
	// A told item's: how things are with it since.
	v.literal("better"),
	v.literal("about_the_same"),
	v.literal("harder"),
	// An event's, ahead of it: how they are bracing.
	v.literal("steady_enough"),
	v.literal("nervous"),
	v.literal("dreading_it"),
	// An event's, after it: how it went.
	v.literal("went_well"),
	v.literal("mixed"),
	v.literal("was_hard"),
	// An event's, before or after it: not an answer. It moves the
	// event to a day they pick (`followUps/eventMove.ts`); the follow-up
	// stays open.
	v.literal("moved")
);
export type AnchorAnswer = Infer<typeof anchorAnswerValidator>;

/**
 * An upcoming event asked about after its day, on its memory item:
 * the day of it asked about ("YYYY-MM-DD", a yearly one's this time round),
 * the answer they gave, when, and the follow-up that asked.
 */
export const eventAskedValidator = v.object({
	answer: anchorAnswerValidator,
	at: v.number(),
	cardId: v.id("follow_up_cards"),
	date: v.string(),
});
export type EventAsked = Infer<typeof eventAskedValidator>;

/**
 * Which event check-in a card was opened for (#1249): the morning of an
 * upcoming event, the morning after it, or an anticipated moment's day.
 */
export const checkInKindValidator = v.union(
	v.literal("day_of"),
	v.literal("day_after"),
	v.literal("moment")
);
export type CheckInKind = Infer<typeof checkInKindValidator>;

/** Why a card was made, when not for a session: an event check-in's push. */
export const cardOriginValidator = v.literal("event_check_in");

/**
 * The card responses an answer can read as. `processed` is the mirror's "I
 * worked through it", kept as its own response for tiers, insights and old
 * builds. It credits no tool on a mirror; on a tool anchor it counts as
 * lighter (`memory/toolOutcomes.ts`).
 */
export const answerResponseValidator = v.union(
	v.literal("lighter"),
	v.literal("still_here"),
	v.literal("heavier"),
	v.literal("processed")
);
type AnswerResponse = Infer<typeof answerResponseValidator>;

export const anchorValidator = v.object({
	/** In the order to show them. */
	answers: v.array(
		v.object({
			answer: anchorAnswerValidator,
			label: v.string(),
			/**
			 * How it reads: the response the card resolves with. Absent for a
			 * choice that isn't an answer and resolves nothing.
			 */
			response: v.optional(answerResponseValidator),
		})
	),
	/**
	 * An event's day, "YYYY-MM-DD" in their calendar: where a day
	 * picker for It got moved starts. Absent on every other kind.
	 */
	date: v.optional(v.string()),
	kind: anchorKindValidator,
	question: v.string(),
});
export type Anchor = Infer<typeof anchorValidator>;
type OfferedAnswer = Anchor["answers"][number];

const MIRROR_ANSWER: Record<AnswerResponse, OfferedAnswer> = {
	heavier: { answer: "heavier", label: "Got heavier", response: "heavier" },
	lighter: { answer: "lighter", label: "Feeling lighter", response: "lighter" },
	processed: {
		answer: "processed",
		label: "I worked through it",
		response: "processed",
	},
	still_here: {
		answer: "still_here",
		label: "Still sitting with it",
		response: "still_here",
	},
};

const ACUTE_ANSWERS = [MIRROR_ANSWER.still_here, MIRROR_ANSWER.lighter];
const MIRROR_ANSWERS = [
	MIRROR_ANSWER.lighter,
	MIRROR_ANSWER.still_here,
	MIRROR_ANSWER.heavier,
	MIRROR_ANSWER.processed,
];

export const TOOL_ANSWERS: readonly OfferedAnswer[] = [
	{ answer: "helped", label: "It helped", response: "lighter" },
	{ answer: "a_little", label: "A little", response: "lighter" },
	{ answer: "not_this_time", label: "Not this time", response: "still_here" },
	{ answer: "heavier", label: "Felt worse after", response: "heavier" },
	{
		answer: "didnt_get_to_it",
		label: "Didn't get to it",
		response: "still_here",
	},
];

export const TOLD_ITEM_ANSWERS: readonly OfferedAnswer[] = [
	{ answer: "better", label: "Better", response: "lighter" },
	{ answer: "about_the_same", label: "About the same", response: "still_here" },
	{ answer: "harder", label: "Harder", response: "heavier" },
];

const EVENT_MOVED: OfferedAnswer = { answer: "moved", label: "It got moved" };

export const EVENT_BEFORE_ANSWERS: readonly OfferedAnswer[] = [
	{ answer: "steady_enough", label: "Steady enough", response: "lighter" },
	{ answer: "nervous", label: "Nervous", response: "still_here" },
	{ answer: "dreading_it", label: "Dreading it", response: "heavier" },
	EVENT_MOVED,
];

export const EVENT_AFTER_ANSWERS: readonly OfferedAnswer[] = [
	{ answer: "went_well", label: "It went well", response: "lighter" },
	{ answer: "mixed", label: "Mixed", response: "still_here" },
	{ answer: "was_hard", label: "It was hard", response: "heavier" },
	EVENT_MOVED,
];

export const withoutMove = (anchor: Anchor): Anchor => ({
	...anchor,
	answers: anchor.answers.filter((a) => a.answer !== EVENT_MOVED.answer),
});

export function movedEventQuestions(name: string | undefined): {
	after: string;
	before: string;
} {
	return name
		? {
				after: `How did ${name} go?`,
				before: `How are you feeling about ${name}, now it's moved?`,
			}
		: {
				after: "How did it go, in the end?",
				before: "How are you feeling about it, now the day has moved?",
			};
}

/**
 * Which version of its question a follow-up asks: an event's
 * `before` it, through the event's day, and `after` it once that day is over
 * where they are. Every other anchor asks the one question, as `before`.
 */
export const anchorVersionValidator = v.union(
	v.literal("before"),
	v.literal("after")
);
export type AnchorVersion = Infer<typeof anchorVersionValidator>;

type AnchorCredit = "anchored_tool" | "tool_used_before";

type VersionedAnswers = Record<AnchorVersion, readonly OfferedAnswer[]>;

const oneVersion = (answers: readonly OfferedAnswer[]): VersionedAnswers => ({
	after: answers,
	before: answers,
});

const ANCHOR_RULES: Record<
	AnchorKind,
	{ answers: VersionedAnswers; credits: AnchorCredit }
> = {
	event: {
		answers: { after: EVENT_AFTER_ANSWERS, before: EVENT_BEFORE_ANSWERS },
		credits: "tool_used_before",
	},
	mirror: { answers: oneVersion(MIRROR_ANSWERS), credits: "tool_used_before" },
	told_item: {
		answers: oneVersion(TOLD_ITEM_ANSWERS),
		credits: "tool_used_before",
	},
	tool: { answers: oneVersion(TOOL_ANSWERS), credits: "anchored_tool" },
};

export function answerReading(
	answer: AnchorAnswer
): AnswerResponse | undefined {
	for (const { answers } of Object.values(ANCHOR_RULES)) {
		for (const offered of [...answers.before, ...answers.after]) {
			if (offered.answer === answer) {
				return offered.response;
			}
		}
	}
}

export const creditsAnchoredTool = (kind: AnchorKind | undefined): boolean =>
	ANCHOR_RULES[kind ?? "mirror"].credits === "anchored_tool";

type AnchoredCard = Pick<
	Doc<"follow_up_cards">,
	| "anchorDate"
	| "anchorKind"
	| "anchorQuestion"
	| "anchorQuestionAfter"
	| "cardText"
	| "tier"
>;

const asksAfterEvent = (card: AnchoredCard, version: AnchorVersion) =>
	card.anchorKind === "event" && card.tier !== "acute" && version === "after";

function anchorQuestionOf(
	card: AnchoredCard,
	version: AnchorVersion
): string | undefined {
	if (
		!card.anchorKind ||
		card.anchorKind === "mirror" ||
		card.tier === "acute"
	) {
		return;
	}
	return asksAfterEvent(card, version)
		? card.anchorQuestionAfter
		: card.anchorQuestion;
}

export function anchorOf(
	card: AnchoredCard,
	version: AnchorVersion = "before"
): Anchor {
	const question = anchorQuestionOf(card, version);
	if (card.anchorKind && question) {
		return {
			answers: [...ANCHOR_RULES[card.anchorKind].answers[version]],
			...(card.anchorKind === "event" && card.anchorDate
				? { date: card.anchorDate }
				: {}),
			kind: card.anchorKind,
			question,
		};
	}
	return {
		answers: card.tier === "acute" ? ACUTE_ANSWERS : MIRROR_ANSWERS,
		kind: "mirror",
		question: card.cardText,
	};
}

export function answersTaken(card: AnchoredCard): OfferedAnswer[] {
	const before = anchorOf(card, "before");
	const after = anchorOf(card, "after");
	return [
		...before.answers,
		...after.answers.filter(
			(a) => !before.answers.some((b) => b.answer === a.answer)
		),
	];
}

/**
 * Answered by how they feel, not by the anchor's own answers: a Telegram check-in
 * before its question is revealed. "Heavier" is on both a tool and a mirror
 * (#1251), so the word alone can't tell them apart.
 */
export const answeredByFeeling = (
	card: Pick<Doc<"follow_up_cards">, "anchorAnswer" | "anchorKind" | "status">
): boolean =>
	card.anchorKind === "tool" &&
	card.status === "resolved" &&
	card.anchorAnswer === undefined;

export const saysHowItWent = (
	kind: AnchorKind | undefined,
	answer: AnchorAnswer | undefined
): boolean => {
	if (!(kind && answer)) {
		return false;
	}
	const { after, before } = ANCHOR_RULES[kind].answers;
	return (
		after.some((a) => a.answer === answer) &&
		!before.some((a) => a.answer === answer)
	);
};

/** An event's answer ahead of it: how they're bracing (#1249). */
export const saysHowItBraces = (
	kind: AnchorKind | undefined,
	answer: AnchorAnswer | undefined
): boolean =>
	kind === "event" &&
	EVENT_BEFORE_ANSWERS.some((a) => a.answer === answer && a.response);

export function cardTextOf(
	card: AnchoredCard,
	version: AnchorVersion = "before"
): string {
	return asksAfterEvent(card, version) ? EVENT_AFTER_CARD_TEXT : card.cardText;
}

export const EVENT_AFTER_CARD_TEXT =
	"Now that it's behind you, how is it sitting with you?";
