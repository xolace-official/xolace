import { ConvexError } from "convex/values";
import { phrasePeak } from "../talk/safety";
import type { ClassificationResult } from "./providers/anthropic";
import type { ModerationResult } from "./providers/moderation";
import {
	evaluateSafeguard,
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

/** It answered twice and never with a reading. A `ConvexError`, so its code survives `runAction`. */
export const classifierDeclined = () =>
	new ConvexError({
		code: DECLINED,
		message: "The classifier answered twice without a reading.",
	});

const isDeclined = (error: unknown) =>
	error instanceof ConvexError &&
	(error.data as { code?: unknown } | undefined)?.code === DECLINED;

/** What an unread entry is stored as: the values the parser gives a reading that says nothing. */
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

/** Null when nothing points to risk, so the caller can ask the person to try again. */
export function safeguardUnread(input: {
	country?: string | null;
	error: unknown;
	moderation: ModerationResult;
	recentMetadata: Parameters<typeof evaluateSafeguard>[2];
	talkPeak?: TalkPeak;
	words: string;
}): SafeguardResult | null {
	const { country, moderation } = input;
	const base = evaluateSafeguard(
		BENEFIT_OF_DOUBT,
		moderation,
		input.recentMetadata,
		country
	);
	let verdict: SafeguardResult = {
		...base,
		triggerEvidence: moderationEvidence(moderation),
	};
	const phrase = phrasePeak(input.words);
	if (phrase) {
		verdict = withPeak(verdict, phrase, country);
	}
	if (isDeclined(input.error)) {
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
