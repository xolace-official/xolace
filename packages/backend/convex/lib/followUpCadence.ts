import { freeEmotionFamily } from "./understandingVocab";
/**
 * The cadence durations are passed to `workflow.start` as args, never read as
 * in-body constants, so cadence tuning never reshapes the workflow function
 * (deterministic journal replay).
 */

export type FollowUpTier = "acute" | "elevated" | "standard";

export interface Cadence {
	expiryMs: number;
	stage1Ms: number;
	stage2Ms: number;
	tier: FollowUpTier;
}

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const TIER_WEIGHT: Record<FollowUpTier, number> = {
	acute: 3,
	elevated: 2,
	standard: 1,
};

const GRIEF_SHAME = new Set([
	"grief",
	"shame",
	"guilt",
	"sadness",
	"loss",
	"bereavement",
	"heartbreak",
]);

export interface CadenceSignals {
	confirmationState?: string | null;
	granularLabel?: string | null;
	intensity?: number | null;
	primaryEmotion?: string | null;
	safeguardLevel?: "none" | "gentle" | "elevated" | "crisis" | null;
}

/**
 * @deprecated the `gave_up` clause only (remove-after: app >= 1.10.0) — the
 * function stays.
 */
export function followUpTier(signals: CadenceSignals): FollowUpTier {
	if (signals.safeguardLevel === "crisis") {
		return "acute";
	}

	const intensity = signals.intensity ?? 0;
	const emotionWords = [signals.primaryEmotion, signals.granularLabel].filter(
		(w): w is string => typeof w === "string" && w.length > 0
	);
	const isGriefShame = emotionWords.some((w) =>
		freeEmotionFamily(w).some((e) => GRIEF_SHAME.has(e))
	);

	if (
		signals.safeguardLevel === "elevated" ||
		(isGriefShame && intensity >= 7) ||
		// DEPRECATED(remove-after: app >= 1.10.0): only pre-#176 clients write gave_up at
		// the cap; new clients reach it only on the isMaxRefinementError race path.
		// No holding/gapNamed equivalent by ruling (doc §8) — a holding session is a
		// completed one, and terseness is not distress.
		signals.confirmationState === "gave_up"
	) {
		return "elevated";
	}

	return "standard";
}

const CADENCE_BY_TIER: Record<FollowUpTier, Omit<Cadence, "tier">> = {
	acute: { expiryMs: 48 * HOUR, stage1Ms: 45 * MINUTE, stage2Ms: 4 * HOUR },
	elevated: { expiryMs: 7 * DAY, stage1Ms: 12 * HOUR, stage2Ms: 1 * DAY },
	standard: { expiryMs: 14 * DAY, stage1Ms: 24 * HOUR, stage2Ms: 3 * DAY },
};

const lifetimeOf = (c: Omit<Cadence, "tier">) =>
	c.stage1Ms + c.stage2Ms + c.expiryMs;

export function followUpLifetimeMs(tier: FollowUpTier): number {
	return lifetimeOf(CADENCE_BY_TIER[tier]);
}

export function secondNudgeAfterMs(tier: FollowUpTier): number {
	const { stage1Ms, stage2Ms } = CADENCE_BY_TIER[tier];
	return stage1Ms + stage2Ms;
}

export function followUpCadence(signals: CadenceSignals): Cadence {
	const tier = followUpTier(signals);
	return { tier, ...CADENCE_BY_TIER[tier] };
}

export function shouldSupersede(
	newTier: FollowUpTier,
	activeTier: FollowUpTier
): boolean {
	return TIER_WEIGHT[newTier] >= TIER_WEIGHT[activeTier];
}

/**
 * @deprecated the `gave_up` clause only (remove-after: app >= 1.10.0) — the
 * function stays.
 */
export function computeRequiresFollowUp(args: {
	storedFlag?: boolean | null;
	confirmationState?: string | null;
	escalationTriggered?: boolean | null;
}): boolean {
	return (
		args.storedFlag === true ||
		// DEPRECATED(remove-after: app >= 1.10.0): only pre-#176 clients write gave_up at
		// the cap; new clients reach it only on the isMaxRefinementError race path.
		// No holding/gapNamed equivalent by ruling (doc §8) — a holding session earns a
		// check-in only through the ordinary signals.
		args.confirmationState === "gave_up" ||
		args.escalationTriggered === true
	);
}

export function abandonRequiresFollowUp(args: {
	escalationTriggered?: boolean | null;
}): boolean {
	return args.escalationTriggered === true;
}

export const FOLLOW_UP_YES_CODES = [
	"grief",
	"shame_guilt",
	"relational_rupture",
	"identity_despair",
	"stuck",
	"high_stakes_worry",
	"intense_stress",
] as const;

export const FOLLOW_UP_NO_CODES = [
	"discharged",
	"low_intensity",
	"future_worry",
	"positive",
	"general_stress",
	"no_trigger",
] as const;

export const FOLLOW_UP_REASON_CODES = [
	...FOLLOW_UP_YES_CODES,
	...FOLLOW_UP_NO_CODES,
	"unknown",
] as const;

export type FollowUpReasonCode = (typeof FOLLOW_UP_REASON_CODES)[number];

const YES_CODES: ReadonlySet<string> = new Set(FOLLOW_UP_YES_CODES);
const NO_CODES: ReadonlySet<string> = new Set(FOLLOW_UP_NO_CODES);

export function parseFollowUpReasonCode(
	requiresFollowUp: boolean,
	raw: unknown
): FollowUpReasonCode {
	if (typeof raw !== "string") {
		return "unknown";
	}
	const code = raw.trim().toLowerCase();
	const side = requiresFollowUp ? YES_CODES : NO_CODES;
	return side.has(code) ? (code as FollowUpReasonCode) : "unknown";
}

export interface FollowUpRead {
	aiRequiresFollowUp?: boolean;
	followUpReason?: string;
	followUpReasonCode?: FollowUpReasonCode;
	noFollowUpReason?: string;
}

export function classifierFlaggedFollowUp(read: FollowUpRead | null): boolean {
	if (!read) {
		return false;
	}
	return read.aiRequiresFollowUp ?? read.followUpReason !== undefined;
}

export function refinedFollowUpRead(
	existing: FollowUpRead,
	next: Required<
		Pick<FollowUpRead, "aiRequiresFollowUp" | "followUpReasonCode">
	> &
		Pick<FollowUpRead, "followUpReason" | "noFollowUpReason">
): FollowUpRead {
	if (next.aiRequiresFollowUp) {
		return {
			aiRequiresFollowUp: true,
			followUpReasonCode: next.followUpReasonCode,
			noFollowUpReason: undefined,
			...(next.followUpReason ? { followUpReason: next.followUpReason } : {}),
		};
	}
	if (classifierFlaggedFollowUp(existing)) {
		return {};
	}
	return {
		aiRequiresFollowUp: false,
		followUpReasonCode: next.followUpReasonCode,
		noFollowUpReason: next.noFollowUpReason,
	};
}

export const FOLLOW_UP_DECISION_SOURCES = [
	"ai",
	"gave_up",
	"escalation",
	"compounding",
	"none",
] as const;

export type FollowUpDecisionSource =
	(typeof FOLLOW_UP_DECISION_SOURCES)[number];

export function followUpDecisionSource(args: {
	requiresFollowUp: boolean;
	escalationTriggered?: boolean | null;
	classifierFlagged: boolean;
	confirmationState?: string | null;
}): FollowUpDecisionSource {
	if (!args.requiresFollowUp) {
		return "none";
	}
	if (args.escalationTriggered === true) {
		return "escalation";
	}
	if (args.classifierFlagged) {
		return "ai";
	}
	if (args.confirmationState === "gave_up") {
		return "gave_up";
	}
	return "ai";
}

const MIN_RETURN_GAP_MS_BY_TIER: Record<FollowUpTier, number> = {
	acute: 30 * MINUTE,
	elevated: 8 * HOUR,
	standard: 8 * HOUR,
};

const TEST_RETURN_GAP_OVERRIDE_MS: number | null = null;

export function minReturnGapForTier(tier: FollowUpTier): number {
	return TEST_RETURN_GAP_OVERRIDE_MS ?? MIN_RETURN_GAP_MS_BY_TIER[tier];
}

export const RESHOW_COOLDOWN_MS = 2 * HOUR;

export function shouldReshowShownCard(args: {
	shownAt: number | null | undefined;
	now: number;
}): boolean {
	if (args.shownAt === null || args.shownAt === undefined) {
		return false;
	}
	return args.now - args.shownAt >= RESHOW_COOLDOWN_MS;
}

export const WAITING_CARD_LIFETIME_MS = 3 * DAY;

export function waitingSince(card: {
	createdAt: number;
	firstShownAt?: number;
	readyAt?: number;
	shownAt?: number;
	status: string;
}): number {
	if (card.status === "shown") {
		return card.firstShownAt ?? card.shownAt ?? card.createdAt;
	}
	return card.readyAt ?? card.createdAt;
}

export function isCardWaiting(
	card: Parameters<typeof waitingSince>[0],
	now: number
): boolean {
	if (card.status !== "ready" && card.status !== "shown") {
		return false;
	}
	return now - waitingSince(card) < WAITING_CARD_LIFETIME_MS;
}

export function shouldEmitReturn(args: {
	cardStatus: string;
	cardCreatedAt: number;
	now: number;
	minGapMs: number;
}): boolean {
	if (args.cardStatus !== "pending") {
		return false;
	}
	return args.now - args.cardCreatedAt >= args.minGapMs;
}
