/**
 * A follow-up's anchor (#1102, #1103): the one thing it asks about, with the
 * question and the answers designed for it. The server decides both, so a
 * client draws whatever it is sent, plus Let it out.
 *
 * Every answer reads as a card response (`userResponse`), so tiers,
 * analytics, tool credit and older builds keep working on that alone. Older
 * builds keep reading `cardText`, always a feeling question, with their own
 * answers.
 *
 * The mirror, a tool the user said helped in that session (#1104), a person
 * or other thing they told Xolace in it (#1106) and an upcoming event they
 * told it (#1107), the last three set by the rewrite after extraction
 * (`followUps/rewrite.ts`). An event is asked about in two versions, before
 * it and after it (`followUps/eventVersion.ts` picks one). Schema-safe: no
 * runtime imports beyond validators.
 *
 * `getWaitingCard` carries the anchor as `anchor`, and
 * `followUps/waiting.getAnchor` reads it by id for a check-in opened with its
 * card in hand (You's Follow-ups). The answer tapped comes back to
 * `resolveCard` as `anchorAnswer`, which `resolveCardCore`
 * (`followUps/resolve.ts`) keeps only when the card offers it.
 *
 * It got moved (`moved`, #1111) is a choice with no `response`, so it is no
 * answer: old builds drop it (the app's `answersOf`), `resolveCard` ignores
 * it, the question writer is never told of it, and a client that shows
 * answers as buttons (Telegram's reveal, #1112) filters it the same way.
 *
 * A new kind adds a row to `ANCHOR_RULES`, a rung to the rewrite's
 * `ANCHOR_RUNGS` (its picker and recheck in the gate, its question's prompt)
 * and its literal to `memoryAnchorKindValidator`.
 */
import { type Infer, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";

/**
 * What the rewrite may anchor a follow-up on, from what memory read in its
 * session. Widened, never narrowed, as anchors arrive.
 */
export const memoryAnchorKindValidator = v.union(
	v.literal("tool"),
	// A person or other thing they told Xolace in that session (#1106).
	v.literal("told_item"),
	// An upcoming event they told it, dated before the second nudge (#1107).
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
	// A tool's (#1104): whether the tool they said helped did so again.
	v.literal("helped"),
	v.literal("a_little"),
	v.literal("not_this_time"),
	v.literal("didnt_get_to_it"),
	// A told item's (#1106): how things are with it since.
	v.literal("better"),
	v.literal("about_the_same"),
	v.literal("harder"),
	// An event's, ahead of it (#1107): how they are bracing.
	v.literal("steady_enough"),
	v.literal("nervous"),
	v.literal("dreading_it"),
	// An event's, after it (#1107): how it went.
	v.literal("went_well"),
	v.literal("mixed"),
	v.literal("was_hard"),
	// An event's, before or after it (#1111): not an answer. It moves the
	// event to a day they pick (`followUps/eventMove.ts`); the follow-up
	// stays open.
	v.literal("moved")
);
export type AnchorAnswer = Infer<typeof anchorAnswerValidator>;

/**
 * An upcoming event asked about after its day (#1107), on its memory item:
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
	 * An event's day (#1111), "YYYY-MM-DD" in their calendar: where a day
	 * picker for It got moved starts. Absent on every other kind.
	 */
	date: v.optional(v.string()),
	kind: anchorKindValidator,
	question: v.string(),
});
export type Anchor = Infer<typeof anchorValidator>;
type OfferedAnswer = Anchor["answers"][number];

// The labels the app has shown since S4, so nothing a user sees changes.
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

// Acute: presence first, so two quiet answers and nothing that asks for more.
const ACUTE_ANSWERS = [MIRROR_ANSWER.still_here, MIRROR_ANSWER.lighter];
const MIRROR_ANSWERS = [
	MIRROR_ANSWER.lighter,
	MIRROR_ANSWER.still_here,
	MIRROR_ANSWER.heavier,
	MIRROR_ANSWER.processed,
];

// A tool's: did the tool they said helped help again? Didn't get to it is an
// answer too (still with it), but credits the tool nothing.
export const TOOL_ANSWERS: readonly OfferedAnswer[] = [
	{ answer: "helped", label: "It helped", response: "lighter" },
	{ answer: "a_little", label: "A little", response: "lighter" },
	{ answer: "not_this_time", label: "Not this time", response: "still_here" },
	{
		answer: "didnt_get_to_it",
		label: "Didn't get to it",
		response: "still_here",
	},
];

// A told item's: how things are with it since. It credits no tool of its
// own: the tool used before the answer gets the credit, as on a mirror.
export const TOLD_ITEM_ANSWERS: readonly OfferedAnswer[] = [
	{ answer: "better", label: "Better", response: "lighter" },
	{ answer: "about_the_same", label: "About the same", response: "still_here" },
	{ answer: "harder", label: "Harder", response: "heavier" },
];

// An event's choice in either version (#1111): it moves the event, so it has
// no response and resolves nothing. Builds from before it draw only answers
// with a response, so they never show it.
const EVENT_MOVED: OfferedAnswer = { answer: "moved", label: "It got moved" };

// An event's, ahead of it (#1107): how they are bracing for it.
export const EVENT_BEFORE_ANSWERS: readonly OfferedAnswer[] = [
	{ answer: "steady_enough", label: "Steady enough", response: "lighter" },
	{ answer: "nervous", label: "Nervous", response: "still_here" },
	{ answer: "dreading_it", label: "Dreading it", response: "heavier" },
	EVENT_MOVED,
];

// An event's, once its day is over (#1107): how it went. Answering one marks
// the event as asked about (`memory/eventAsked.ts`).
export const EVENT_AFTER_ANSWERS: readonly OfferedAnswer[] = [
	{ answer: "went_well", label: "It went well", response: "lighter" },
	{ answer: "mixed", label: "Mixed", response: "still_here" },
	{ answer: "was_hard", label: "It was hard", response: "heavier" },
	EVENT_MOVED,
];

/**
 * An anchor without It got moved (#1111): an event that comes round every
 * year (a birthday, the day someone died) keeps its day.
 */
export const withoutMove = (anchor: Anchor): Anchor => ({
	...anchor,
	answers: anchor.answers.filter((a) => a.answer !== EVENT_MOVED.answer),
});

/**
 * A moved event's two questions (#1111), in place of the writer's, which
 * may name the day it was on. They name no day, so they hold on the new
 * one and after it: the event by its `name`, said to them, else by none.
 */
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
 * Which version of its question a follow-up asks (#1107): an event's
 * `before` it, through the event's day, and `after` it once that day is over
 * where they are. Every other anchor asks the one question, as `before`.
 */
export const anchorVersionValidator = v.union(
	v.literal("before"),
	v.literal("after")
);
export type AnchorVersion = Infer<typeof anchorVersionValidator>;

/**
 * Which tool an answer to each kind of anchor credits (#1079, #1104): the
 * tool it anchored on, by its own answer (`memory/toolOutcomes.ts`), or the
 * tool used before the answer, by the response the answer reads as.
 */
type AnchorCredit = "anchored_tool" | "tool_used_before";

/** One kind of anchor's answers in each version of its question. */
type VersionedAnswers = Record<AnchorVersion, readonly OfferedAnswer[]>;

/** The same answers whichever version: an anchor with one question. */
const oneVersion = (answers: readonly OfferedAnswer[]): VersionedAnswers => ({
	after: answers,
	before: answers,
});

/**
 * Each anchor kind's rules: its answers in each version and what they
 * credit. A new kind starts here; the rest of its checklist is in this
 * file's header.
 */
const ANCHOR_RULES: Record<
	AnchorKind,
	{ answers: VersionedAnswers; credits: AnchorCredit }
> = {
	// Its answers credit the tool used before them, as a mirror's do.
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

/**
 * The response an answer reads as, wherever it is offered (each key reads
 * the same in every set), or undefined for a choice that is no answer (It
 * got moved). For a client that carries only the answer's key, such as a
 * Telegram button (#1112): `resolveCardCore` still drops a key the card no
 * longer takes, and this reading then stands as the response.
 */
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

/**
 * Whether an answer to this kind of anchor credits the tool it anchored on,
 * not the tool used before it. A card with no stored anchor asks the mirror.
 */
export const creditsAnchoredTool = (kind: AnchorKind | undefined): boolean =>
	ANCHOR_RULES[kind ?? "mirror"].credits === "anchored_tool";

/** The card fields a follow-up's anchor is read from. */
type AnchoredCard = Pick<
	Doc<"follow_up_cards">,
	| "anchorDate"
	| "anchorKind"
	| "anchorQuestion"
	| "anchorQuestionAfter"
	| "cardText"
	| "tier"
>;

/** An event's follow-up, asked once its day is over: never an acute card. */
const asksAfterEvent = (card: AnchoredCard, version: AnchorVersion) =>
	card.anchorKind === "event" && card.tier !== "acute" && version === "after";

/** The stored anchor's question in this version, or undefined: ask the mirror. */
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

/**
 * What a follow-up asks and which answers it offers, from its card: its
 * stored anchor when the rewrite gave it one (never on an acute card), in
 * the version asked now (an event's, `followUps/eventVersion.ts`), else its
 * mirror, asked in `cardText`.
 */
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

/**
 * Every answer a follow-up takes, whichever version it was shown in: one
 * opened before an event's day ended may be answered after it.
 */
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
 * Whether an answer says how an anchored event went (#1107): one only its
 * after version offers. It marks the event as asked about; a before-answer
 * marks nothing.
 */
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

/**
 * The feeling question old builds, the nudge and the widget show (ADR 0005,
 * its public-surface rule unchanged): `cardText`, or once an anchored
 * event's day is over, a feeling question for after it that never names it.
 */
export function cardTextOf(
	card: AnchoredCard,
	version: AnchorVersion = "before"
): string {
	return asksAfterEvent(card, version) ? EVENT_AFTER_CARD_TEXT : card.cardText;
}

/** An event-anchored follow-up's feeling question once the event has passed. */
export const EVENT_AFTER_CARD_TEXT =
	"Now that it's behind you, how is it sitting with you?";
