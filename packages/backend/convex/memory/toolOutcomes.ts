import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { creditsAnchoredTool } from "../followUps/anchors";

export const CREDITED_ANSWERS = ["lighter", "still_here", "heavier"] as const;
export type CreditedAnswer = (typeof CREDITED_ANSWERS)[number];
export const creditedAnswerValidator = v.union(
	...CREDITED_ANSWERS.map((answer) => v.literal(answer))
);

const isCreditedAnswer = (
	answer: string | undefined
): answer is CreditedAnswer =>
	CREDITED_ANSWERS.includes(answer as CreditedAnswer);

const STEP: Record<CreditedAnswer, number> = {
	heavier: -0.15,
	lighter: 0.1,
	still_here: -0.05,
};

const A_LITTLE_STEP = STEP.lighter / 2;

export interface ToolCredit {
	answer: CreditedAnswer;
	step: number;
}

export function answerCredit(
	card: Pick<
		Doc<"follow_up_cards">,
		| "anchorAnswer"
		| "anchorKind"
		| "checkInKind"
		| "helpedPick"
		| "origin"
		| "userResponse"
	>
): ToolCredit | null {
	// An event check-in's answer credits a tool only the morning after
	// (#1249): how the day went says what helped; how they're bracing for it,
	// or for a moment, says nothing about a tool. A What helped? pick on one
	// does: it credits the tool they picked, and never a guessed one.
	if (
		card.origin === "event_check_in" &&
		card.checkInKind !== "day_after" &&
		!card.helpedPick
	) {
		return null;
	}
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

export const MIN_TOOL_WEIGHT = 0.1;
/**
 * A kit tool starts at a confirmed tool's weight: the "medium" importance
 * extraction gives one (#1195), so before any outcome it ranks by fit.
 */
export const KIT_TOOL_WEIGHT = 0.6;
const MAX_TOOL_WEIGHT = 1;

export function toolWeightAfter(weight: number, credit: ToolCredit): number {
	const next = weight + credit.step;
	return Math.min(MAX_TOOL_WEIGHT, Math.max(MIN_TOOL_WEIGHT, next));
}
