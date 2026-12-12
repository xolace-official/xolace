import { v } from "convex/values";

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
// =============================================================

/** The answers that credit a tool; a dismiss or a "processed" says nothing. */
export const CREDITED_ANSWERS = ["lighter", "still_here", "heavier"] as const;
export type CreditedAnswer = (typeof CREDITED_ANSWERS)[number];
/** An outcome event's answer (`memory_outcome_events.answer`). */
export const creditedAnswerValidator = v.union(
	...CREDITED_ANSWERS.map((answer) => v.literal(answer))
);

export const isCreditedAnswer = (
	answer: string | undefined
): answer is CreditedAnswer =>
	CREDITED_ANSWERS.includes(answer as CreditedAnswer);

/** How far each answer moves a tool's weight. */
const STEP: Record<CreditedAnswer, number> = {
	heavier: -0.15,
	lighter: 0.1,
	still_here: -0.05,
};

/** A tool that never helps sinks to here, never to nothing. */
export const MIN_TOOL_WEIGHT = 0.1;
const MAX_TOOL_WEIGHT = 1;

/** A tool's weight after an answer, kept within [MIN_TOOL_WEIGHT, 1]. */
export function toolWeightAfter(
	weight: number,
	answer: CreditedAnswer
): number {
	const next = weight + STEP[answer];
	return Math.min(MAX_TOOL_WEIGHT, Math.max(MIN_TOOL_WEIGHT, next));
}
