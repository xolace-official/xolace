import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { creditsAnchoredTool } from "../followUps/anchors";

// =============================================================
// TOOL OUTCOMES (#1079, support kit hooks): how a follow-up answer moves the
// weight of the tool used before it. Pure: the importance loop of episodes
// (episodicImportance.ts), applied to tools.
//
// Lighter raises it; still sitting with it fades it a little, heavier more,
// so a tool that never helps sinks. Growth is gentler than decay, as with
// episodes: an answer is noisy evidence, and several tools may have been
// tried before it. A faded tool keeps a floor: it stays theirs and
// searchable, just offered last. Removing it is forget's job.
//
// A follow-up anchored on a tool (#1104) credits that tool from the answer
// to it: It helped as lighter, A little half as much, Not this time as still
// with it, and Didn't get to it not at all.
// =============================================================

/** The answers that credit a tool; a dismiss or a "processed" says nothing. */
export const CREDITED_ANSWERS = ["lighter", "still_here", "heavier"] as const;
export type CreditedAnswer = (typeof CREDITED_ANSWERS)[number];
/** An outcome event's answer (`memory_outcome_events.answer`). */
export const creditedAnswerValidator = v.union(
	...CREDITED_ANSWERS.map((answer) => v.literal(answer))
);

const isCreditedAnswer = (
	answer: string | undefined
): answer is CreditedAnswer =>
	CREDITED_ANSWERS.includes(answer as CreditedAnswer);

/** How far each answer moves a tool's weight. */
const STEP: Record<CreditedAnswer, number> = {
	heavier: -0.15,
	lighter: 0.1,
	still_here: -0.05,
};

/** A little (#1104): up, by half what It helped moves it. */
const A_LITTLE_STEP = STEP.lighter / 2;

/** What an answer credits a tool: the reading kept, and how far it moves it. */
export interface ToolCredit {
	answer: CreditedAnswer;
	step: number;
}

/**
 * What a follow-up's answer credits a tool, or null for nothing. Anchored on
 * a tool (#1104), the anchor's answer decides: A little moves it half as
 * far, Didn't get to it not at all, and an older build's I worked through
 * it counts as lighter. A tool they picked under What got you there?
 * (#1109) is credited as lighter too: they said it got them there.
 * Otherwise the response, as today: lighter, still with it or heavier, and
 * nothing for the rest.
 */
export function answerCredit(
	card: Pick<
		Doc<"follow_up_cards">,
		"anchorAnswer" | "anchorKind" | "helpedPick" | "userResponse"
	>
): ToolCredit | null {
	const anchored = creditsAnchoredTool(card.anchorKind);
	if (anchored && card.anchorAnswer === "didnt_get_to_it") {
		return null;
	}
	if (anchored && card.anchorAnswer === "a_little") {
		return { answer: "lighter", step: A_LITTLE_STEP };
	}
	const answer =
		(anchored || card.helpedPick) && card.userResponse === "processed"
			? "lighter"
			: card.userResponse;
	return isCreditedAnswer(answer) ? { answer, step: STEP[answer] } : null;
}

/** A tool that never helps sinks to here, never to nothing. */
export const MIN_TOOL_WEIGHT = 0.1;
const MAX_TOOL_WEIGHT = 1;

/** A tool's weight after an answer, kept within [MIN_TOOL_WEIGHT, 1]. */
export function toolWeightAfter(weight: number, credit: ToolCredit): number {
	const next = weight + credit.step;
	return Math.min(MAX_TOOL_WEIGHT, Math.max(MIN_TOOL_WEIGHT, next));
}
