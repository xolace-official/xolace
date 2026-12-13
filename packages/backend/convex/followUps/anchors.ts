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
 * Only the mirror for now; told events, tools and other told items come with
 * #1104 and #1106. Schema-safe: no runtime imports beyond validators.
 */
import { type Infer, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";

/** What a follow-up asks about. Widened, never narrowed, as anchors arrive. */
export const anchorKindValidator = v.literal("mirror");
export type AnchorKind = Infer<typeof anchorKindValidator>;

/** Every answer an anchor may offer, by its key. */
export const anchorAnswerValidator = v.union(
	v.literal("lighter"),
	v.literal("still_here"),
	v.literal("heavier"),
	v.literal("processed")
);
export type AnchorAnswer = Infer<typeof anchorAnswerValidator>;

/** The card responses an answer can read as. */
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
type AnchorOption = Anchor["answers"][number];

// The labels the app has shown since S4, so nothing a user sees changes.
const MIRROR_ANSWER: Record<AnswerResponse, AnchorOption> = {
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

/** What a follow-up asks and which answers it offers, from its card. */
export function anchorOf(
	card: Pick<Doc<"follow_up_cards">, "cardText" | "tier">
): Anchor {
	return {
		answers: card.tier === "acute" ? ACUTE_ANSWERS : MIRROR_ANSWERS,
		kind: "mirror",
		question: card.cardText,
	};
}

/**
 * The offered answer an anchor answer names, or null when this follow-up
 * doesn't offer it (a stale or wrong client): then only the response counts.
 */
export function offeredAnswer(
	card: Pick<Doc<"follow_up_cards">, "cardText" | "tier">,
	answer: AnchorAnswer
): AnchorOption | null {
	return anchorOf(card).answers.find((a) => a.answer === answer) ?? null;
}
