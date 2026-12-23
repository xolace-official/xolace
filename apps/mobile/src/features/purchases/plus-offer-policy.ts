export type PlusOfferMoment = 1 | 2 | 3 | 4 | 5;

export type PlusOfferSurface =
	| "session_close"
	| "mirror_landed"
	| "profile_insight";

export type PlusOfferVariant = "default" | "register";

export const PLUS_OFFER_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;
export const PLUS_OFFER_FULL_STOP_MS = 30 * 24 * 60 * 60 * 1000;
export const PLUS_OFFER_DISMISSAL_LIMIT = 3;

export type PlusOfferDecision =
	| {
			show: false;
			reason:
				| "safeguard"
				| "full_stop"
				| "session_cap"
				| "back_to_back"
				| "cooldown"
				| "no_candidate";
	  }
	/** `moment` is null for a user-initiated surface — those have no moment id. */
	| { show: true; moment: PlusOfferMoment | null; variant: PlusOfferVariant };

export interface PlusOfferInput {
	candidates?: PlusOfferMoment[];
	dismissalCount?: number;
	fullStopSince?: number | null;
	lastDismissedAt?: Partial<Record<PlusOfferSurface, number>>;
	now: number;
	registerComplaint?: boolean;
	safeguardActive: boolean;
	shownLastSession?: boolean;
	shownThisSession?: boolean;
	surface: PlusOfferSurface;
	userInitiated?: boolean;
}

export function choosePlusOffer({
	candidates = [],
	surface,
	safeguardActive,
	userInitiated = false,
	lastDismissedAt = {},
	dismissalCount = 0,
	fullStopSince = null,
	shownThisSession = false,
	shownLastSession = false,
	registerComplaint = false,
	now,
}: PlusOfferInput): PlusOfferDecision {
	if (safeguardActive) {
		return { reason: "safeguard", show: false };
	}

	const variant: PlusOfferVariant = registerComplaint ? "register" : "default";

	if (userInitiated) {
		return { moment: null, show: true, variant };
	}

	const stopped =
		dismissalCount >= PLUS_OFFER_DISMISSAL_LIMIT &&
		fullStopSince !== null &&
		now - fullStopSince < PLUS_OFFER_FULL_STOP_MS;
	if (stopped) {
		return { reason: "full_stop", show: false };
	}

	if (shownThisSession) {
		return { reason: "session_cap", show: false };
	}
	if (shownLastSession) {
		return { reason: "back_to_back", show: false };
	}

	if (candidates.length === 0) {
		return { reason: "no_candidate", show: false };
	}

	const dismissedAt = lastDismissedAt[surface];
	if (dismissedAt !== undefined && now - dismissedAt < PLUS_OFFER_COOLDOWN_MS) {
		return { reason: "cooldown", show: false };
	}

	return { moment: candidates[0], show: true, variant };
}

export interface PitchContext {
	dismissalCount: number;
	fullStopSince: number | null;
	/** The session a gift offer last showed in (#1035): one budget for both offers. */
	giftShownSessionId?: string | null;
	lastDismissedAt: number | undefined;
	now: number;
	previousSessionId: string | null;
	safeguardActive: boolean;
	sessionId: string | null;
	shownSessionId: string | null;
}

/**
 * Whether every mention of Xolace+ is resting: under a safeguard, in the week
 * after a pitch is dismissed, or in the full stop. All that Today's line goes by
 * (#1337).
 */
export function pitchesRest(c: PitchContext): boolean {
	const stopped =
		c.dismissalCount >= PLUS_OFFER_DISMISSAL_LIMIT &&
		c.fullStopSince !== null &&
		c.now - c.fullStopSince < PLUS_OFFER_FULL_STOP_MS;
	const cooling =
		c.lastDismissedAt !== undefined &&
		c.now - c.lastDismissedAt < PLUS_OFFER_COOLDOWN_MS;
	return c.safeguardActive || stopped || cooling;
}

/**
 * Whether the end of a session may pitch Xolace+: not while pitches rest, not
 * two sessions running, and not beside or right after a gift offer.
 */
export function pitchAllowed(c: PitchContext): boolean {
	const shownThis = c.sessionId !== null && c.shownSessionId === c.sessionId;
	const shownLast =
		c.previousSessionId !== null && c.shownSessionId === c.previousSessionId;
	const gift = c.giftShownSessionId ?? null;
	const giftShown =
		gift !== null && (gift === c.sessionId || gift === c.previousSessionId);
	return !(pitchesRest(c) || giftShown || (shownLast && !shownThis));
}
