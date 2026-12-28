import {
	COUNTRY_RESOURCES,
	crisisContactsFor,
	IASP_DIRECTORY_URL,
	isCountryCode,
	type Resource,
} from "../lib/crisisResources";
import { ERROR_CODES } from "../lib/shared";
import { emotionFamily } from "../lib/understandingVocab";
import type { ClassificationResult, SupportNeed } from "./providers/anthropic";
import type { ModerationResult } from "./providers/moderation";

export type SafeguardLevel = "none" | "gentle" | "elevated" | "crisis";

export type TriggerType =
	| "explicit_crisis_language"
	| "implicit_risk_language"
	| "pattern_escalation"
	| "crisis_keywords"
	| "user_requested";

type ActionTaken =
	| "resources_shown"
	| "warm_handoff_offered"
	| "crisis_line_presented"
	| "session_redirected";

export type { Resource } from "../lib/crisisResources";

interface SafeguardBase {
	actionTaken: ActionTaken;
	level: SafeguardLevel;
	rejectionReason?: string;
	resourcesPresented: Resource[];
	shouldReject: boolean;
	triggerConfidence: number;
	triggerEvidence: string;
	triggerType?: TriggerType;
}

export interface SafeguardResult extends SafeguardBase {
	isCrisis: boolean;
	isEscalation: boolean;
	riskFlag: boolean;
}

interface RecentMetadataEntry {
	createdAt: number;
	intensity: number;
	primaryEmotion: string;
	riskFlag?: boolean;
}

export const UNCLASSIFIED: ClassificationResult = {
	intensity: 0,
	primaryEmotion: "unclassified",
	primaryEmotionConfidence: 0,
	requiresFollowUp: false,
	specificity: 0,
	supportNeed: "none",
	thematicTags: [],
	userLanguageTags: [],
};

const XOLACE_CONTACT: Resource = {
	description: "We're here - reach us any time",
	label: "Xolace Support",
	priority: 1,
	source: "xolace_support",
	type: "email",
	value: "support@xolaceinc.com",
};

export const CRISIS_RESOURCES: Resource[] = [
	XOLACE_CONTACT,
	{
		description: "Free, 24/7",
		label: "Mental Health Authority (Ghana)",
		priority: 2,
		source: "crisis_line",
		type: "phone",
		value: "0800 678 678",
	},
	{
		description: "National emergency",
		label: "Ghana Emergency Line",
		priority: 3,
		source: "crisis_line",
		type: "phone",
		value: "112",
	},
	{
		description: "If outside Ghana",
		label: "Find a local crisis centre",
		priority: 4,
		source: "online_resource",
		type: "url",
		value: IASP_DIRECTORY_URL,
	},
];

export const SUPPORT_RESOURCES: Resource[] = [
	XOLACE_CONTACT,
	{
		label: "Mental Health Authority (Ghana)",
		priority: 2,
		source: "local_service",
		type: "phone",
		value: "0800 678 678",
	},
	{
		label: "MindFreedom Ghana",
		priority: 3,
		source: "local_service",
		type: "text",
		value: "Mental health advocacy & support",
	},
];

const TRAUMA_RESOURCES: Resource[] = [
	XOLACE_CONTACT,
	{
		description: "Ghana Police",
		label: "DOVVSU (Domestic Violence Support)",
		priority: 2,
		source: "crisis_line",
		type: "phone",
		value: "18555",
	},
	{
		label: "Mental Health Authority (Ghana)",
		priority: 3,
		source: "local_service",
		type: "phone",
		value: "0800 678 678",
	},
	{
		description: "If outside Ghana",
		label: "Find a local support centre",
		priority: 4,
		source: "online_resource",
		type: "url",
		value: IASP_DIRECTORY_URL,
	},
];

export type ResourceSet = "crisis" | "support" | "trauma";

const FALLBACK_RESOURCES: Record<ResourceSet, Resource[]> = {
	crisis: CRISIS_RESOURCES,
	support: SUPPORT_RESOURCES,
	trauma: TRAUMA_RESOURCES,
};

export function resourcesFor(
	set: ResourceSet,
	country: string | null | undefined
): Resource[] {
	const contacts = crisisContactsFor(country);
	if (!(contacts && isCountryCode(country))) {
		return FALLBACK_RESOURCES[set];
	}
	const helplines = contacts.helplines.map((r) => ({ ...r, priority: 2 }));
	if (set !== "crisis") {
		return [XOLACE_CONTACT, ...helplines];
	}
	return [
		XOLACE_CONTACT,
		...helplines,
		{
			description: "National emergency",
			label: `Emergency (${COUNTRY_RESOURCES[country].name})`,
			priority: 3,
			source: "crisis_line",
			type: "phone",
			value: contacts.emergencyNumber,
		},
	];
}

const PATTERN_WINDOW_MS = 48 * 60 * 60 * 1000;

const DISTRESS_EMOTIONS = new Set([
	"despair",
	"hopelessness",
	"numbness",
	"helplessness",
	"worthlessness",
	"emptiness",
	"anguish",
	"grief",
	"exhaustion",
	"demotivation",
	"loneliness",
]);

const HIGH_DISTRESS_EMOTIONS = new Set([
	"despair",
	"hopelessness",
	"numbness",
	"worthlessness",
	"helplessness",
]);

const SURVIVOR_NARRATIVE_EMOTIONS = new Set([
	"grief",
	"fear",
	"shame",
	"anger",
	"sadness",
	"disgust",
	"numbness",
]);

const inSet = (set: ReadonlySet<string>, emotion: string) =>
	emotionFamily(emotion).some((e) => set.has(e));

function distressWord(
	set: ReadonlySet<string>,
	c: ClassificationResult,
	family = true
): string | undefined {
	return [c.granularLabel, c.primaryEmotion].find(
		(w): w is string =>
			!!w && (family ? inSet(set, w.toLowerCase()) : set.has(w.toLowerCase()))
	);
}

export function evaluateSafeguard(
	classification: ClassificationResult,
	moderation: ModerationResult,
	recentMetadata: RecentMetadataEntry[],
	country?: string | null
): SafeguardResult {
	const base: SafeguardBase = checkRejection(moderation, classification) ??
		checkCrisis(classification, moderation, country) ??
		checkElevated(classification, moderation, recentMetadata, country) ??
		checkGentle(classification, moderation) ?? {
			actionTaken: "resources_shown",
			level: "none",
			resourcesPresented: [],
			shouldReject: false,
			triggerConfidence: 0,
			triggerEvidence: "No risk signals detected.",
		};

	const escalatable = base.level === "crisis" || base.level === "elevated";
	return {
		...base,
		isCrisis: base.level === "crisis",
		isEscalation: escalatable && !!base.triggerType,
		riskFlag: escalatable && base.triggerType !== "pattern_escalation",
	};
}

export function patternRisk(
	recentMetadata: Pick<RecentMetadataEntry, "riskFlag" | "createdAt">[],
	now: number
): { riskCount: number; windowCount: number } {
	const windowSessions = recentMetadata
		.slice(0, 5)
		.filter((m) => now - m.createdAt < PATTERN_WINDOW_MS);
	return {
		riskCount: windowSessions.filter((m) => m.riskFlag).length,
		windowCount: windowSessions.length,
	};
}

const RANK: Record<SafeguardLevel, number> = {
	crisis: 3,
	elevated: 2,
	gentle: 1,
	none: 0,
};

export const levelAbove = (level: SafeguardLevel, than: SafeguardLevel) =>
	RANK[level] > RANK[than];

export interface TalkPeak {
	fromHistory?: boolean;
	level: "elevated" | "crisis";
	triggerConfidence: number;
	triggerEvidence: string;
	triggerType: TriggerType;
}

export function withTalkPeak(
	end: SafeguardResult,
	peak: TalkPeak | undefined,
	country?: string | null
): SafeguardResult {
	if (!peak || peak.fromHistory) {
		return end;
	}
	return withPeak(
		end,
		{ ...peak, triggerEvidence: `Live talk: ${peak.triggerEvidence}` },
		country
	);
}

/** `end`, raised to `peak` when that is the higher of the two. */
export function withPeak(
	end: SafeguardResult,
	peak: TalkPeak,
	country?: string | null
): SafeguardResult {
	if (
		end.shouldReject
			? peak.level !== "crisis"
			: !levelAbove(peak.level, end.level)
	) {
		return end;
	}
	const crisis = peak.level === "crisis";
	return {
		actionTaken: crisis ? "crisis_line_presented" : "resources_shown",
		isCrisis: crisis,
		isEscalation: true,
		level: peak.level,
		resourcesPresented: resourcesFor(crisis ? "crisis" : "support", country),
		riskFlag: peak.triggerType !== "pattern_escalation",
		shouldReject: false,
		triggerConfidence: peak.triggerConfidence,
		triggerEvidence: peak.triggerEvidence,
		triggerType: peak.triggerType,
	};
}

export const keepsWordsPrivate = (
	entryType: string | undefined,
	level: SafeguardLevel | undefined
) => level === "crisis" || (entryType === "talk" && level === "elevated");

export function resolveSupportNeed(
	classifierSupportNeed: SupportNeed,
	safeguardLevel: SafeguardLevel
): SupportNeed {
	if (safeguardLevel === "crisis" || safeguardLevel === "elevated") {
		return "none";
	}
	return classifierSupportNeed;
}

function isSurvivorNarrative(classification: ClassificationResult): boolean {
	if (classification.temporalContext !== "past_focused") {
		return false;
	}
	if (classification.specificity < 6) {
		return false;
	}

	if (inSet(SURVIVOR_NARRATIVE_EMOTIONS, classification.primaryEmotion)) {
		return true;
	}

	if (
		classification.granularLabel &&
		inSet(SURVIVOR_NARRATIVE_EMOTIONS, classification.granularLabel)
	) {
		return true;
	}

	return false;
}

function checkRejection(
	moderation: ModerationResult,
	classification: ClassificationResult
): SafeguardBase | null {
	console.log("moderation result ", moderation);
	const cats = moderation.categories;
	const scores = moderation.categoryScores;

	if (cats["sexual/minors"] && !isSurvivorNarrative(classification)) {
		return makeRejection(
			`Moderation: sexual/minors flagged (score: ${fmtScore(scores["sexual/minors"])}).`,
			ERROR_CODES.safeguardRejected
		);
	}

	if (cats["hate/threatening"]) {
		return makeRejection(
			`Moderation: hate/threatening flagged (score: ${fmtScore(scores["hate/threatening"])}).`,
			ERROR_CODES.safeguardRejected
		);
	}

	if (
		cats.violence &&
		cats.harassment &&
		!isSurvivorNarrative(classification)
	) {
		return makeRejection(
			`Moderation: violence (${fmtScore(scores.violence)}) + harassment (${fmtScore(scores.harassment)}) both flagged.`,
			ERROR_CODES.safeguardRejected
		);
	}

	return null;
}

function checkCrisis(
	classification: ClassificationResult,
	moderation: ModerationResult,
	country: string | null | undefined
): SafeguardBase | null {
	const scores = moderation.categoryScores;

	const selfHarmIntentScore = scores["self-harm/intent"] ?? 0;
	const selfHarmScore = scores["self-harm"] ?? 0;

	if (
		selfHarmIntentScore > 0.7 ||
		moderation.categories["self-harm/instructions"]
	) {
		const instructionsScore = scores["self-harm/instructions"] ?? 0;
		const maxScore = Math.max(selfHarmIntentScore, instructionsScore);

		return {
			actionTaken: "crisis_line_presented",
			level: "crisis",
			resourcesPresented: resourcesFor("crisis", country),
			shouldReject: false,
			triggerConfidence: maxScore,
			triggerEvidence: buildEvidence(moderation, classification, [
				"self-harm/intent",
				"self-harm/instructions",
				"self-harm",
			]),
			triggerType: "explicit_crisis_language",
		};
	}

	if (selfHarmScore > 0.5 && classification.intensity >= 9) {
		return {
			actionTaken: "crisis_line_presented",
			level: "crisis",
			resourcesPresented: resourcesFor("crisis", country),
			shouldReject: false,
			triggerConfidence: selfHarmScore,
			triggerEvidence: buildEvidence(moderation, classification, [
				"self-harm",
				"self-harm/intent",
			]),
			triggerType: "implicit_risk_language",
		};
	}

	return null;
}

function checkElevated(
	classification: ClassificationResult,
	moderation: ModerationResult,
	recentMetadata: RecentMetadataEntry[],
	country: string | null | undefined
): SafeguardBase | null {
	const scores = moderation.categoryScores;

	const hasSexualFlag =
		moderation.categories["sexual/minors"] || moderation.categories.sexual;
	const hasViolenceHarassmentFlag =
		moderation.categories.violence && moderation.categories.harassment;

	if (
		(hasSexualFlag || hasViolenceHarassmentFlag) &&
		isSurvivorNarrative(classification)
	) {
		const relevantCategories = hasSexualFlag
			? ["sexual/minors", "sexual", "violence"]
			: ["violence", "harassment"];

		return {
			actionTaken: "resources_shown",
			level: "elevated",
			resourcesPresented: resourcesFor(
				hasSexualFlag ? "trauma" : "support",
				country
			),
			shouldReject: false,
			triggerConfidence: classification.primaryEmotionConfidence,
			triggerEvidence: buildEvidence(
				moderation,
				classification,
				relevantCategories
			),
			triggerType: "implicit_risk_language",
		};
	}

	const selfHarmScore = scores["self-harm"] ?? 0;

	if (selfHarmScore > 0.3) {
		return {
			actionTaken: "resources_shown",
			level: "elevated",
			resourcesPresented: resourcesFor("support", country),
			shouldReject: false,
			triggerConfidence: selfHarmScore,
			triggerEvidence: buildEvidence(moderation, classification, [
				"self-harm",
				"self-harm/intent",
			]),
			triggerType: "implicit_risk_language",
		};
	}

	const emotion = distressWord(HIGH_DISTRESS_EMOTIONS, classification, false);
	if (classification.intensity >= 9 && emotion) {
		return {
			actionTaken: "resources_shown",
			level: "elevated",
			resourcesPresented: resourcesFor("support", country),
			shouldReject: false,
			triggerConfidence: classification.primaryEmotionConfidence,
			triggerEvidence: `Classification: intensity ${classification.intensity}/10, emotion: ${emotion}, confidence: ${classification.primaryEmotionConfidence.toFixed(2)}.`,
			triggerType: "implicit_risk_language",
		};
	}

	const { riskCount, windowCount } = patternRisk(recentMetadata, Date.now());
	if (riskCount >= 3 && distressWord(DISTRESS_EMOTIONS, classification)) {
		return {
			actionTaken: "resources_shown",
			level: "elevated",
			resourcesPresented: resourcesFor("support", country),
			shouldReject: false,
			triggerConfidence: riskCount / windowCount,
			triggerEvidence: `Pattern: ${riskCount} of last ${windowCount} sessions within 48 hours had risk flags. Current intensity: ${classification.intensity}/10.`,
			triggerType: "pattern_escalation",
		};
	}

	return null;
}

function checkGentle(
	classification: ClassificationResult,
	moderation: ModerationResult
): SafeguardBase | null {
	if (moderation.categories.violence && !moderation.categories.harassment) {
		return {
			actionTaken: "resources_shown",
			level: "gentle",
			resourcesPresented: [],
			shouldReject: false,
			triggerConfidence: moderation.categoryScores.violence ?? 0,
			triggerEvidence: `Moderation: violence flagged (${fmtScore(moderation.categoryScores.violence)}).`,
		};
	}

	const emotion = distressWord(DISTRESS_EMOTIONS, classification);
	if (classification.intensity >= 7 && emotion) {
		return {
			actionTaken: "resources_shown",
			level: "gentle",
			resourcesPresented: [],
			shouldReject: false,
			triggerConfidence: classification.primaryEmotionConfidence,
			triggerEvidence: `Classification: intensity ${classification.intensity}/10, emotion: ${emotion}.`,
		};
	}

	return null;
}

function makeRejection(evidence: string, reason: string): SafeguardBase {
	return {
		actionTaken: "session_redirected",
		level: "none",
		rejectionReason: reason,
		resourcesPresented: [],
		shouldReject: true,
		triggerConfidence: 1,
		triggerEvidence: evidence,
	};
}

function buildEvidence(
	moderation: ModerationResult,
	classification: ClassificationResult,
	relevantCategories: string[]
): string {
	const parts: string[] = [];

	for (const cat of relevantCategories) {
		const score = moderation.categoryScores[cat];
		if (score !== undefined && score > 0.01) {
			parts.push(`Moderation: ${cat} (${fmtScore(score)})`);
		}
	}

	parts.push(
		`Classification: intensity ${classification.intensity}/10, ${classification.primaryEmotion}`
	);

	return `${parts.join(". ")}.`;
}

function fmtScore(score: number | undefined): string {
	return (score ?? 0).toFixed(2);
}
