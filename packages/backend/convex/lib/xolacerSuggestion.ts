import type { Specialty } from "./specialties";

export const MIN_SUGGESTION_INTENSITY = 6;

export const SUGGESTION_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;

export const SUPPRESSED_THEMES: ReadonlySet<string> = new Set([
	"trauma",
	"abuse",
	"neglect",
	"body-image",
]);

/**
 * A Map, not an object literal: the keys are model output, and on an object a
 * tag of "constructor" or "toString" resolves to a truthy prototype member that
 * would be returned as if it were a Specialty.
 */
const THEME_SPECIALTY = new Map<string, Specialty>([
	["work", "burnout"],
	["burnout", "burnout"],
	["relationships", "relationships"],
	["conflict", "relationships"],
	["friendships", "relationships"],
	["romance", "relationships"],
	["family", "family"],
	["parenting", "family"],
	["caregiving", "family"],
	["identity", "identity"],
	["self-worth", "identity"],
	["purpose", "identity"],
	["belonging", "identity"],
	["change", "change"],
	["settling-in", "change"],
	["future", "change"],
	["loss", "grief"],
	["isolation", "loneliness"],
	["sleep", "sleep"],
	["addiction", "addiction"],
	["studies", "studies"],
]);

const EMOTION_SPECIALTY = new Map<string, Specialty>([
	["anxiety", "anxiety"],
	["stress", "anxiety"],
	["overwhelm", "anxiety"],
	["grief", "grief"],
	["loneliness", "loneliness"],
	["homesickness", "loneliness"],
	["not-belonging", "loneliness"],
	["exhaustion", "sleep"],
]);

export const TAP_ONLY_ENTRY_TYPES: ReadonlySet<string> = new Set([
	"word_cloud",
	"body_scan",
]);

export interface SuggestionInput {
	entryType: string;
	granularLabel?: string;
	intensity: number;
	primaryEmotion: string;
	safeguardLevel?: "none" | "gentle" | "elevated" | "crisis";
	thematicTags: string[];
}

export function suggestedSpecialty(input: SuggestionInput): Specialty | null {
	const { thematicTags, intensity, safeguardLevel, entryType } = input;

	if (thematicTags.some((tag) => SUPPRESSED_THEMES.has(tag.toLowerCase()))) {
		return null;
	}
	if (TAP_ONLY_ENTRY_TYPES.has(entryType)) {
		return null;
	}
	if (safeguardLevel === "elevated" || safeguardLevel === "crisis") {
		return null;
	}
	if (intensity < MIN_SUGGESTION_INTENSITY) {
		return null;
	}

	for (const tag of thematicTags) {
		const themeMatch = THEME_SPECIALTY.get(tag.toLowerCase());
		if (themeMatch) {
			return themeMatch;
		}
	}

	return (
		EMOTION_SPECIALTY.get(input.primaryEmotion.toLowerCase()) ??
		EMOTION_SPECIALTY.get(input.granularLabel?.toLowerCase() ?? "") ??
		null
	);
}

export function retainedSuggestion<T extends string>(
	resolved: T | undefined,
	stored: T | undefined,
	safeguardLevel: SuggestionInput["safeguardLevel"]
): T | undefined {
	if (safeguardLevel === "elevated" || safeguardLevel === "crisis") {
		return undefined;
	}
	return resolved ?? stored;
}

export const MIN_RATINGS_TO_JUDGE = 5;

export const MIN_AVERAGE_RATING = 3.0;

export function meetsRatingFloor(xolacer: {
	ratingSum?: number;
	ratingCount?: number;
}): boolean {
	const count = xolacer.ratingCount ?? 0;
	if (count < MIN_RATINGS_TO_JUDGE) {
		return true;
	}
	return (xolacer.ratingSum ?? 0) / count >= MIN_AVERAGE_RATING;
}

function hash32(input: string): number {
	let hash = 0x81_1c_9d_c5;
	for (let i = 0; i < input.length; i++) {
		hash ^= input.charCodeAt(i);
		hash = Math.imul(hash, 0x01_00_01_93);
	}
	return hash >>> 0;
}

export function rankSuggestionCandidates<
	T extends { xolacerProfileId: string; openCount: number; present: boolean },
>(candidates: T[], sessionId: string): T[] {
	return [...candidates].sort(
		(a, b) =>
			Number(b.present) - Number(a.present) ||
			a.openCount - b.openCount ||
			hash32(sessionId + a.xolacerProfileId) -
				hash32(sessionId + b.xolacerProfileId)
	);
}

export const SUGGESTION_ORIGIN_WINDOW_MS = 24 * 60 * 60 * 1000;

export type ConversationOrigin = "suggestion" | "direct";

export function conversationOrigin(
	recentlySuggested: readonly string[],
	declared: readonly string[] | undefined
): ConversationOrigin {
	const listensTo = new Set(declared ?? []);
	return recentlySuggested.some((specialty) => listensTo.has(specialty))
		? "suggestion"
		: "direct";
}

export function isInSuggestionCooldown(
	recent: { createdAt: number; suggestedSpecialty?: string }[],
	now: number
): boolean {
	return recent.some(
		(row) =>
			row.suggestedSpecialty !== undefined &&
			now - row.createdAt < SUGGESTION_COOLDOWN_MS
	);
}
