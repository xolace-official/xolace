import type { Id } from "../_generated/dataModel";
import { posthog } from "../posthog";

/**
 * Never which question, its words or the session. What each one counts:
 * `docs/analytics/kept-questions.md`.
 */
interface KeptQuestionEvents {
	kept_question_answered: Record<never, never>;
	kept_question_kept: { replaced: boolean };
	kept_question_lapsed: Record<never, never>;
	kept_question_let_go: Record<never, never>;
	kept_question_offered: Record<never, never>;
}
export type KeptQuestionEvent = keyof KeptQuestionEvents;

export const KEPT_QUESTION_EVENT_KEYS = {
	kept_question_answered: [],
	kept_question_kept: ["replaced"],
	kept_question_lapsed: [],
	kept_question_let_go: [],
	kept_question_offered: [],
} as const satisfies {
	[E in KeptQuestionEvent]: readonly (keyof KeptQuestionEvents[E])[];
};

const CRISIS = "crisis";

/**
 * No crisis session gets this far: it is never offered a question (`offer.ts`), and
 * `countAnswered` counts an answer only once its session closed calm.
 */
export async function captureKeptQuestion<E extends KeptQuestionEvent>(
	ctx: Parameters<typeof posthog.capture>[0],
	event: E,
	person: Id<"emotional_profiles">,
	properties: KeptQuestionEvents[E]
): Promise<void> {
	const allowed: readonly string[] = KEPT_QUESTION_EVENT_KEYS[event];
	const given: [string, unknown][] = Object.entries(properties);
	if (given.some(([, value]) => value === CRISIS)) {
		return;
	}
	try {
		await posthog.capture(ctx, {
			distinctId: person,
			event,
			properties: Object.fromEntries(
				given.filter(([key]) => allowed.includes(key))
			),
		});
	} catch (error) {
		console.error(`[kept questions] ${event} capture failed`, error);
	}
}
