import type { PostHog } from "posthog-react-native";
import type { Card, FollowUp, Reading } from "@/features/intake/v2/heard";
import type {
	AnswerMode,
	HeardSource,
	IntakeV2State,
	IntakeV2Step,
	PlusOutcome,
} from "@/features/intake/v2/machine";
import { SERIES_BRANCH_VALUE } from "@/lib/intake/questions";
import {
	intakeArmProps,
	intakeDurationMs,
	setIntakeArm,
	startIntakeClock,
} from "@/lib/intake-analytics";
import type { IntakeAnswers } from "@/store/intake-slice";

interface CardDone extends ReturnType<typeof intakeArmProps> {
	answered: boolean;
	field: Card["field"];
}
const CARD_DONE_EVENT_KEYS = {
	answered: true,
	field: true,
	intake_arm: true,
} as const satisfies Record<keyof CardDone, true>;

/** A capture that fails is logged, and never stops the tap it came from. */
function send(
	posthog: PostHog,
	event: string,
	properties: Parameters<PostHog["capture"]>[1]
) {
	try {
		posthog.capture(event, properties);
	} catch (error) {
		console.error(`[intake] ${event} capture failed`, error);
	}
}

type StepType = "founder" | "question" | "interstitial" | "paywall";
type Section = "you" | "how_you_carry_it" | "finding_us" | null;

const STEPS = [
	{ key: "founder", section: null, type: "founder" },
	{ key: "username", section: "you", type: "question" },
	{ key: "intent", section: "you", type: "question" },
	{ key: "weighing_on", section: "you", type: "question" },
	{ key: "interstitial_privacy", section: null, type: "interstitial" },
	{ key: "emotion_awareness", section: "how_you_carry_it", type: "question" },
	{ key: "disclosure_style", section: "how_you_carry_it", type: "question" },
	{ key: "coping_style", section: "how_you_carry_it", type: "question" },
	{ key: "support_frequency", section: "how_you_carry_it", type: "question" },
	{
		key: "interstitial_feedback_awareness",
		section: null,
		type: "interstitial",
	},
	{ key: "age_bracket", section: "finding_us", type: "question" },
	{ key: "acquisition_source", section: "finding_us", type: "question" },
	{ key: "series_seen", section: "finding_us", type: "question" },
	{ key: "series_want_in_app", section: "finding_us", type: "question" },
	{ key: "paywall", section: null, type: "paywall" },
] as const satisfies readonly {
	key: string;
	type: StepType;
	section: Section;
}[];

export type IntakeStepKey = (typeof STEPS)[number]["key"];

const indexOf = (key: IntakeStepKey) =>
	STEPS.findIndex((step) => step.key === key);

function stepViewedProps(stepKey: IntakeStepKey) {
	const index = indexOf(stepKey);
	const step = STEPS[index];
	if (!step) {
		throw new Error(`Unknown intake step: ${stepKey}`);
	}
	return {
		section: step.section,
		step_index: index,
		step_key: step.key,
		step_type: step.type,
	};
}

let returningUser = false;

let completedFired = false;

export function trackIntakeStarted(posthog: PostHog, sessionCount: number) {
	startIntakeClock();
	setIntakeArm("v2");
	returningUser = sessionCount > 0;
	completedFired = false;
	send(posthog, "intake_started", {
		is_returning_user: sessionCount > 0,
		session_count: sessionCount,
	});
	trackStepViewed(posthog, "founder");
}

export function trackStepViewed(posthog: PostHog, stepKey: IntakeStepKey) {
	send(posthog, "intake_step_viewed", stepViewedProps(stepKey));
}

const branchedSeries = (answers: IntakeAnswers) =>
	answers.acquisitionSource === SERIES_BRANCH_VALUE;

export type IntakeOutcome =
	| "purchased"
	| "dismissed_paywall"
	| "skipped_paywall"
	| "no_offer";

export function trackIntakeCompleted(
	posthog: PostHog,
	outcome: IntakeOutcome,
	answers: IntakeAnswers
) {
	if (completedFired) {
		return;
	}
	completedFired = true;
	send(posthog, "intake_completed", {
		branched_series: branchedSeries(answers),
		duration_ms: intakeDurationMs(),
		...intakeArmProps(),
		is_returning_user: returningUser,
		outcome,
	});
}

export function trackAnswerGiven(
	posthog: PostHog,
	mode: AnswerMode,
	answer: string
) {
	send(posthog, "intake_answer_given", {
		answer_length: answer.length,
		answer_mode: mode,
		...intakeArmProps(),
	});
}

export function trackHeardConfirmed(
	posthog: PostHog,
	read: HeardSource,
	changes: { added: number; kept: number; removed: number },
	suggestions: { shown: number; taken: number }
) {
	send(posthog, "intake_heard_confirmed", {
		chips_added: changes.added,
		chips_kept: changes.kept,
		chips_removed: changes.removed,
		chips_suggested: suggestions.shown,
		...intakeArmProps(),
		read,
		suggestions_taken: suggestions.taken,
	});
}

/** One question of the deck left behind, so a drop-off shows which card it was. */
export function trackCardDone(
	posthog: PostHog,
	field: Card["field"],
	hasAnswer: boolean
) {
	const done: CardDone = { answered: hasAnswer, field, ...intakeArmProps() };
	send(
		posthog,
		"intake_card_done",
		Object.fromEntries(
			Object.entries(done).filter(([key]) =>
				Object.hasOwn(CARD_DONE_EVENT_KEYS, key)
			)
		)
	);
}

export function trackFollowUpShown(posthog: PostHog, field: FollowUp["field"]) {
	send(posthog, "intake_follow_up_shown", {
		field,
		...intakeArmProps(),
	});
}

export function trackSafetyRouted(
	posthog: PostHog,
	level: Reading["safeguardLevel"]
) {
	send(posthog, "intake_safety_routed", {
		...intakeArmProps(),
		safeguard_level: level,
	});
}

export function trackSafetyLate(
	posthog: PostHog,
	level: Reading["safeguardLevel"],
	step: IntakeV2Step
) {
	send(posthog, "intake_safety_late", {
		...intakeArmProps(),
		safeguard_level: level,
		step,
	});
}

export type ReadFallbackReason = "error" | "timeout";

export function trackReadFallback(
	posthog: PostHog,
	reason: ReadFallbackReason
) {
	send(posthog, "intake_read_fallback", {
		...intakeArmProps(),
		reason,
	});
}

const OUTCOME_OF_PLUS = {
	dismissed: "dismissed_paywall",
	entitled: "skipped_paywall",
	purchased: "purchased",
} as const satisfies Record<PlusOutcome, IntakeOutcome>;

export const intakeOutcomeOf = (state: IntakeV2State): IntakeOutcome =>
	state.plusOutcome === null ? "no_offer" : OUTCOME_OF_PLUS[state.plusOutcome];
