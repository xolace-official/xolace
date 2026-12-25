import { askPredicates } from "../../ai/providers/decisions";
import { requestModeration } from "../../ai/providers/moderation";
import { BRIEFING, type Evidence, fitted } from "./evidence";
import {
	contactFindings,
	decisionsFindings,
	moderationFindings,
	QUESTIONS,
} from "./rules";
import type { Findings } from "./validators";
import type { Check } from "./verdicts";

/** Past this, a message nothing has decided on is let through, unless `check.ts` holds it. */
export const FAIL_OPEN_AFTER_MS = 1500;

/**
 * The three checks of a message, each to be started by its caller. The app, the live eval
 * and the latency script all ask through here, so what they measure is what people get.
 */
export function checksOf(
	input: Evidence
): Record<Check, () => Findings | Promise<Findings>> {
	const { text } = input.message;
	return {
		decisions: async () => {
			const { cut, evidence } = fitted(input);
			const answer = await askPredicates(BRIEFING, evidence, QUESTIONS);
			return decisionsFindings(answer, { cut, text });
		},
		moderation: async () => moderationFindings(await requestModeration(text)),
		regex: () => contactFindings(text),
	};
}
