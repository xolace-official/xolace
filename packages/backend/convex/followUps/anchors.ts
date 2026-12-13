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
 * The mirror, and a tool the user said helped in that session (#1104, set by
 * the rewrite after extraction: `followUps/rewrite.ts`). Told events and
 * other told items come with #1106 and #1107. Schema-safe: no runtime imports
 * beyond validators.
 */
import { type Infer, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";

/** What a follow-up asks about. Widened, never narrowed, as anchors arrive. */
export const anchorKindValidator = v.union(
	v.literal("mirror"),
	v.literal("tool")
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
	v.literal("didnt_get_to_it")
);
export type AnchorAnswer = Infer<typeof anchorAnswerValidator>;

/**
 * The card responses an answer can read as. `processed` is the mirror's "I
 * worked through it", kept as its own response for tiers, insights and old
 * builds. It credits no tool on a mirror; on a tool anchor it counts as
 * lighter (`memory/toolOutcomes.ts`).
 */
const answerResponseValidator = v.union(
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
export const TOOL_ANSWERS: OfferedAnswer[] = [
	{ answer: "helped", label: "It helped", response: "lighter" },
	{ answer: "a_little", label: "A little", response: "lighter" },
	{ answer: "not_this_time", label: "Not this time", response: "still_here" },
	{
		answer: "didnt_get_to_it",
		label: "Didn't get to it",
		response: "still_here",
	},
];

/**
 * What a follow-up asks and which answers it offers, from its card: its
 * stored anchor when the rewrite gave it one (never on an acute card), else
 * its mirror, asked in `cardText`.
 */
export function anchorOf(
	card: Pick<
		Doc<"follow_up_cards">,
		"anchorKind" | "anchorQuestion" | "cardText" | "tier"
	>
): Anchor {
	if (
		card.anchorKind === "tool" &&
		card.anchorQuestion &&
		card.tier !== "acute"
	) {
		return {
			answers: TOOL_ANSWERS,
			kind: "tool",
			question: card.anchorQuestion,
		};
	}
	return {
		answers: card.tier === "acute" ? ACUTE_ANSWERS : MIRROR_ANSWERS,
		kind: "mirror",
		question: card.cardText,
	};
}
