import Anthropic from "@anthropic-ai/sdk";
import {
	type FollowUpReasonCode,
	parseFollowUpReasonCode,
} from "../../lib/followUpCadence";
import { PRIMARY_EMOTIONS, THEMATIC_TAGS } from "../../lib/understandingVocab";

let client: Anthropic | null = null;

export function getAnthropicClient(): Anthropic {
	if (!client) {
		client = new Anthropic({
			maxRetries: 4,
			// Reads ANTHROPIC_API_KEY from process.env automatically
			timeout: 30_000,
		});
	}
	return client;
}

export const CLASSIFIER_MODEL = "claude-haiku-5-5";
export const CLASSIFIER_VERSION = "classifier-v2-haiku-5.5";

export const ARTICULATOR_MODEL = "claude-sonnet-5-5";
export const ARTICULATOR_VERSION = "articulator-v2-sonnet-5.5";

export const DISTILLER_MODEL = "claude-haiku-5-5";
export const DISTILLER_VERSION = "distiller-v2-haiku-5.5";

export const REFLECTION_LIGHT_MODEL = "claude-haiku-5-5";
export const REFLECTION_LIGHT_VERSION = "reflect-light-v2-haiku-5.5";

export const REFLECTION_CONSOLIDATION_MODEL = "claude-sonnet-5-5";
export const REFLECTION_CONSOLIDATION_VERSION =
	"reflect-consolidation-v3-sonnet-5.5";

export const PATHS_MODEL = "claude-haiku-5-5";
export const PATHS_VERSION = "paths-v2-haiku-5.5";

export const NOTIFICATION_MODEL = "claude-haiku-5-5";
export const ACKNOWLEDGE_MODEL = "claude-haiku-5-5";
export const SLOT_FILL_MODEL = "claude-haiku-5-5";
export const CHAT_MODERATION_MODEL = "claude-haiku-5-5";
export const FOLLOW_UP_CARD_MODEL = "claude-haiku-5-5";
export const INTAKE_READER_MODEL = "claude-haiku-5-5";
export const TALK_DEMO_MODEL = "claude-haiku-5-5";

/**
 * The 5.5 models think by default; Haiku 5.5 turns it off with "disabled",
 * Sonnet 5.5 rejects that and calls its lowest setting "between_tools" — which
 * SDK 0.92 doesn't type yet, hence the cast. Both need effort ≤ high (default).
 */
export function thinkingOff(model: string): Anthropic.ThinkingConfigParam {
	return (
		model.startsWith("claude-sonnet-5-5")
			? { type: "between_tools" }
			: { type: "disabled" }
	) as Anthropic.ThinkingConfigParam;
}

export interface ClassificationResult {
	followUpReason?: string;
	followUpReasonCode?: FollowUpReasonCode;
	granularLabel?: string;
	intensity: number;
	noFollowUpReason?: string;
	primaryEmotion: string;
	primaryEmotionConfidence: number;
	requiresFollowUp: boolean;
	secondaryEmotion?: string;
	specificity: number;
	supportNeed: SupportNeed;
	temporalContext?: "past_focused" | "present_focused" | "future_focused";
	thematicTags: string[];
	userLanguageTags: string[];
}

export type SupportNeed = "none" | "light" | "active";

const VALID_PRIMARY_EMOTIONS: ReadonlySet<string> = new Set(PRIMARY_EMOTIONS);
const VALID_THEMATIC_TAGS: ReadonlySet<string> = new Set(THEMATIC_TAGS);

/** Words the classifier puts for a feeling when it is declining to name one. */
const NOT_A_FEELING = new Set([
	"",
	"n/a",
	"none",
	"unclassifiable",
	"unclassified",
	"unknown",
]);

const VALID_SUPPORT_NEEDS = new Set(["none", "light", "active"]);

const INTERRUPTED =
	"Something interrupted this moment. You can try again when you're ready.";
const FULL =
	"The space is a little full right now. Take a breath and try again in a moment.";

/** What a person may be shown of a failed call. */
export function sanitizeAiError(error: unknown): string {
	const msg = error instanceof Error ? error.message : "";
	const busy =
		msg.includes("overloaded_error") ||
		msg.startsWith("529") ||
		msg.includes("rate_limit") ||
		msg.startsWith("429");
	return busy ? FULL : INTERRUPTED;
}

export function extractTextFromResponse(message: Anthropic.Message): string {
	for (const block of message.content) {
		if (block.type === "text") {
			return block.text;
		}
	}
	return "";
}

/**
 * Throws when the reply holds no reading: no JSON, or JSON without a feeling and an
 * intensity. Defaults for those two would pass a refusal off as a calm entry. A feeling
 * off our list is still a reading.
 */
export function parseClassificationResponse(raw: string): ClassificationResult {
	const start = raw.indexOf("{");
	const end = raw.lastIndexOf("}");
	const cleaned =
		start >= 0 && end > start ? raw.slice(start, end + 1) : raw.trim();

	const parsed = JSON.parse(cleaned);

	const rawEmotion =
		typeof parsed.primaryEmotion === "string"
			? parsed.primaryEmotion.trim().toLowerCase()
			: "";
	const intensity = Number(parsed.intensity);
	if (NOT_A_FEELING.has(rawEmotion) || !(intensity > 0)) {
		throw new Error("The classifier's reply holds no reading.");
	}

	const result: ClassificationResult = {
		intensity: clamp(Math.round(intensity), 1, 10),
		primaryEmotion: VALID_PRIMARY_EMOTIONS.has(rawEmotion)
			? rawEmotion
			: "confusion",
		primaryEmotionConfidence: clamp(
			Number(parsed.primaryEmotionConfidence) || 0.3,
			0,
			1
		),
		requiresFollowUp: parsed.requiresFollowUp === true,
		specificity: clamp(Math.round(Number(parsed.specificity) || 5), 1, 10),
		supportNeed: VALID_SUPPORT_NEEDS.has(parsed.supportNeed)
			? (parsed.supportNeed as SupportNeed)
			: "none",
		thematicTags: Array.isArray(parsed.thematicTags)
			? [
					...new Set<string>(
						parsed.thematicTags
							.filter((t: unknown): t is string => typeof t === "string")
							.map((t: string) => t.toLowerCase())
							.filter((t: string) => VALID_THEMATIC_TAGS.has(t))
					),
				].slice(0, 5)
			: [],
		userLanguageTags: Array.isArray(parsed.userLanguageTags)
			? parsed.userLanguageTags
					.filter((t: unknown) => typeof t === "string")
					.slice(0, 5)
			: [],
	};

	if (typeof parsed.granularLabel === "string" && parsed.granularLabel) {
		result.granularLabel = parsed.granularLabel.toLowerCase();
	}
	if (typeof parsed.secondaryEmotion === "string" && parsed.secondaryEmotion) {
		result.secondaryEmotion = parsed.secondaryEmotion.toLowerCase();
	}
	if (
		parsed.temporalContext === "past_focused" ||
		parsed.temporalContext === "present_focused" ||
		parsed.temporalContext === "future_focused"
	) {
		result.temporalContext = parsed.temporalContext;
	}
	if (
		result.requiresFollowUp &&
		typeof parsed.followUpReason === "string" &&
		parsed.followUpReason.trim()
	) {
		result.followUpReason = parsed.followUpReason.trim();
	}
	if (
		!result.requiresFollowUp &&
		typeof parsed.noFollowUpReason === "string" &&
		parsed.noFollowUpReason.trim()
	) {
		result.noFollowUpReason = parsed.noFollowUpReason.trim();
	}
	result.followUpReasonCode = parseFollowUpReasonCode(
		result.requiresFollowUp,
		parsed.followUpReasonCode
	);

	return result;
}

function clamp(value: number, min: number, max: number): number {
	return Math.min(Math.max(value, min), max);
}
