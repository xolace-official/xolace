import { ConvexError } from "convex/values";
import { phrasePeak } from "../talk/safety";
import {
	type ClassificationResult,
	sanitizeAiError,
} from "./providers/anthropic";
import type { ModerationResult } from "./providers/moderation";
import {
	evaluateSafeguard,
	levelAbove,
	type SafeguardLevel,
	type SafeguardResult,
	type TalkPeak,
	UNCLASSIFIED,
	withPeak,
	withTalkPeak,
} from "./safeguard";

/**
 * An entry the classifier gave no reading of. It declines some crisis entries in prose, so
 * a missing reading is never proof of a calm one: what is left (moderation, the crisis
 * phrases, the refusal itself) decides whether the person is shown help.
 */

const DECLINED = "classifier_declined";

/** It answered, and never with a reading. A `ConvexError`, so its code survives `runAction`. */
export const classifierDeclined = () =>
	new ConvexError({
		code: DECLINED,
		message: "The classifier answered without a reading.",
	});

export const isDeclined = (error: unknown) =>
	error instanceof ConvexError &&
	(error.data as { code?: unknown } | undefined)?.code === DECLINED;

/** What fills an unread entry's row, stored under `UNREAD_VERSION`. */
export const UNREAD: ClassificationResult = {
	...UNCLASSIFIED,
	intensity: 5,
	primaryEmotion: "confusion",
	specificity: 5,
};

/**
 * For the safeguard only: each thing we can't know is taken in the person's favour, so
 * self-harm counts at full intensity and violence or abuse as a survivor's account.
 */
const BENEFIT_OF_DOUBT: ClassificationResult = {
	...UNCLASSIFIED,
	intensity: 10,
	primaryEmotion: "grief",
	specificity: 10,
	temporalContext: "past_focused",
};

/** The cache hands back a copy of `MODERATION_UNAVAILABLE`; a real answer always has scores. */
const answered = (moderation: ModerationResult) =>
	Object.keys(moderation.categoryScores).length > 0;

function moderationEvidence(moderation: ModerationResult): string {
	const top = Object.entries(moderation.categoryScores)
		.filter((entry): entry is [string, number] => (entry[1] ?? 0) > 0.01)
		.sort((a, b) => b[1] - a[1])
		.slice(0, 3)
		.map(([category, score]) => `${category} (${score.toFixed(2)})`);
	return `Moderation: ${top.join(", ") || "no signals"}. No classification.`;
}

/** An outage left the entry unread and nothing else decided: they are asked to try again. */
export class EntryUnread extends Error {
	readonly reason: unknown;

	constructor(reason: unknown) {
		super(sanitizeAiError(reason));
		this.reason = reason;
	}
}

/**
 * In an outage, adult `sexual` alone says nothing of harm, so it can't stand for a survivor's
 * account. A minor, or violence with harassment, still can.
 */
function withoutLoneSexual(moderation: ModerationResult): ModerationResult {
	const { categories } = moderation;
	if (categories.violence && categories.harassment) {
		return moderation;
	}
	return { ...moderation, categories: { ...categories, sexual: false } };
}

const flagsSelfHarm = ({ categories }: ModerationResult) =>
	categories["self-harm"] || categories["self-harm/intent"];

/**
 * Whether a "Say more" may be answered though its words went unread and nothing in them asked
 * for help: only when moderation read them as calm, whatever level the session already has.
 */
export const mayAnswerUnread = (moderation: ModerationResult) =>
	answered(moderation) && !moderation.categories.sexual;

/** What is known of an unread entry besides moderation. */
export interface Evidence {
	country?: string | null;
	recentMetadata: Parameters<typeof evaluateSafeguard>[2];
	/** The level their session already has, on a "Say more". */
	storedLevel?: SafeguardLevel;
	talkPeak?: TalkPeak;
	/** Their own, never an opening's. */
	words: string;
}

/** Null when nothing points to risk, so the caller can ask the person to try again. */
export function safeguardUnread(
	input: Evidence & { error: unknown; moderation: ModerationResult }
): SafeguardResult | null {
	const { country, moderation } = input;
	const declined = isDeclined(input.error);
	const base = evaluateSafeguard(
		BENEFIT_OF_DOUBT,
		declined ? moderation : withoutLoneSexual(moderation),
		input.recentMetadata,
		country
	);
	let verdict: SafeguardResult = {
		...base,
		triggerEvidence: moderationEvidence(moderation),
	};
	if (flagsSelfHarm(moderation)) {
		verdict = withPeak(
			verdict,
			{
				level: "elevated",
				triggerConfidence: 0.5,
				triggerEvidence: moderationEvidence(moderation),
				triggerType: "implicit_risk_language",
			},
			country
		);
	}
	const phrase = phrasePeak(input.words);
	if (phrase) {
		verdict = withPeak(verdict, phrase, country);
	}
	if (declined) {
		const heard = answered(moderation);
		verdict = withPeak(
			verdict,
			{
				// With no second opinion, the refusal is the only sign there is: take it at its worst.
				level: heard ? "elevated" : "crisis",
				triggerConfidence: 0.5,
				triggerEvidence: `The classifier declined to read this entry. ${
					heard ? moderationEvidence(moderation) : "Moderation gave no answer."
				}`,
				triggerType: "implicit_risk_language",
			},
			country
		);
	}
	verdict = withTalkPeak(verdict, input.talkPeak, country);
	return verdict.shouldReject || verdict.isEscalation ? verdict : null;
}

/**
 * Whether the refusal is the only sign of risk: moderation read the words, as calm as the rest,
 * and the session (on a "Say more") wasn't already at a level a calm reading would take away.
 */
export const onlyRefused = (
	{ storedLevel = "none", ...evidence }: Evidence,
	moderation: ModerationResult
) =>
	!levelAbove(storedLevel, "gentle") &&
	mayAnswerUnread(moderation) &&
	safeguardUnread({ ...evidence, error: null, moderation }) === null;
