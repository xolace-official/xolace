import {
	type ExerciseSimilarity,
	type ExerciseTitle,
	isAtRisk,
	matchExercise,
} from "../exercises/match";
import type { ClassificationResult } from "./providers/anthropic";
import {
	type ClaimStrength,
	type EpisodicScores,
	routeClaimStrength,
} from "./routing";
import type { SafeguardResult } from "./safeguard";

export type MirrorTone =
	| "poetic"
	| "gentle"
	| "direct"
	| "adaptive"
	| "witnessed";

export interface MirrorPlan {
	claimStrength: ClaimStrength;
	exerciseTitle: ExerciseTitle;
	isCrisis: boolean;
	isEscalation: boolean;
	requiresFollowUp: boolean;
	riskFlag: boolean;
	tone: MirrorTone;
}

export function resolveMirrorTone(
	rawMirrorTone: string | undefined,
	isPremium: boolean
): MirrorTone {
	const raw = rawMirrorTone ?? "adaptive";
	return (raw === "witnessed" && !isPremium ? "adaptive" : raw) as MirrorTone;
}

export function decideMirrorOutcome(
	input: {
		rawMirrorTone: string | undefined;
		isPremium: boolean;
		classification: ClassificationResult;
		safeguard: SafeguardResult;
		entryType: string;
		profileReachedToday: boolean;
		exerciseSimilarity?: ExerciseSimilarity;
	} & EpisodicScores
): MirrorPlan {
	const { classification, safeguard } = input;

	const rankedTitles = matchExercise(
		{
			atRisk: isAtRisk({
				escalated: safeguard.isCrisis || safeguard.isEscalation,
				riskFlag: safeguard.riskFlag,
				safeguardLevel: safeguard.level,
			}),
			confirmationState: "confirmed",
			entryType: input.entryType,
			granularLabel: classification.granularLabel,
			intensity: classification.intensity,
			primaryEmotion: classification.primaryEmotion,
			userLanguageTags: classification.userLanguageTags,
		},
		input.exerciseSimilarity
	);

	return {
		claimStrength: routeClaimStrength({
			atCap: false,
			confidence: classification.primaryEmotionConfidence,
			entryType: input.entryType,
			episodicScore: input.episodicScore,
			episodicTopScore: input.episodicTopScore,
			gapNamedThisSession: false,
			isEscalation: safeguard.isEscalation,
			profileReachedToday: input.profileReachedToday,
			specificity: classification.specificity,
		}),
		exerciseTitle:
			classification.primaryEmotionConfidence < 0.6 ? "reset" : rankedTitles[0],
		isCrisis: safeguard.isCrisis,
		isEscalation: safeguard.isEscalation,
		requiresFollowUp:
			safeguard.isEscalation || classification.requiresFollowUp === true,
		riskFlag: safeguard.riskFlag,
		tone: resolveMirrorTone(input.rawMirrorTone, input.isPremium),
	};
}
