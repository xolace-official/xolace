import { isWeak } from "../memory/recallRank";

export type ClaimStrength = "reaching" | "holding" | "measured" | "confident";

export const EPISODIC_CONNECT_FLOOR = 0.35;

export interface EpisodicScores {
	episodicScore?: number;
	episodicTopScore?: number;
}

export function memoryConnected(scores: EpisodicScores): boolean {
	if (scores.episodicScore !== undefined) {
		return !isWeak(scores.episodicScore);
	}
	return (
		scores.episodicTopScore !== undefined &&
		scores.episodicTopScore >= EPISODIC_CONNECT_FLOOR
	);
}

const HIGH_CONFIDENCE = 0.75;
const LOW_SPECIFICITY = 3;
const HIGH_SPECIFICITY = 6;

const REACH_ELIGIBLE_ENTRY_TYPES = new Set([
	"open_prompt",
	"guided_entry",
	"voice",
	"word_cloud",
]);

export interface ClaimStrengthSignal extends EpisodicScores {
	atCap: boolean;
	confidence: number;
	entryType: string;
	gapNamedThisSession: boolean;
	isEscalation: boolean;
	profileReachedToday: boolean;
	specificity: number;
	userFeedback?: string;
}

export function routeClaimStrength(input: ClaimStrengthSignal): ClaimStrength {
	const suppressed =
		!REACH_ELIGIBLE_ENTRY_TYPES.has(input.entryType) ||
		input.isEscalation ||
		(input.profileReachedToday && !input.gapNamedThisSession);

	if (!suppressed) {
		if (input.atCap && input.gapNamedThisSession) {
			return "holding";
		}

		if (input.specificity < LOW_SPECIFICITY && !memoryConnected(input)) {
			if (input.gapNamedThisSession) {
				return "holding";
			}
			if (!input.atCap) {
				return "reaching";
			}
		}
	}

	const base =
		input.confidence >= HIGH_CONFIDENCE && input.specificity >= HIGH_SPECIFICITY
			? "confident"
			: "measured";

	return input.userFeedback === "not_quite" && base === "confident"
		? "measured"
		: base;
}
