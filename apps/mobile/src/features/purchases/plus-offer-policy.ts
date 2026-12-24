export type PlusOfferSurface =
	| "session_close"
	| "mirror_landed"
	| "profile_insight";

const PLUS_OFFER_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;
export const PLUS_OFFER_FULL_STOP_MS = 30 * 24 * 60 * 60 * 1000;
export const PLUS_OFFER_DISMISSAL_LIMIT = 3;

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
 * after a pitch is dismissed, in the full stop, or beside or right after a gift
 * offer. All that Today's line goes by (#1337).
 */
export function pitchesRest(c: PitchContext): boolean {
	const stopped =
		c.dismissalCount >= PLUS_OFFER_DISMISSAL_LIMIT &&
		c.fullStopSince !== null &&
		c.now - c.fullStopSince < PLUS_OFFER_FULL_STOP_MS;
	const cooling =
		c.lastDismissedAt !== undefined &&
		c.now - c.lastDismissedAt < PLUS_OFFER_COOLDOWN_MS;
	const gift = c.giftShownSessionId ?? null;
	const giftShown =
		gift !== null && (gift === c.sessionId || gift === c.previousSessionId);
	return c.safeguardActive || stopped || cooling || giftShown;
}

/**
 * Whether the end of a session may pitch Xolace+: not while pitches rest, and
 * not two sessions running.
 */
export function pitchAllowed(c: PitchContext): boolean {
	const shownThis = c.sessionId !== null && c.shownSessionId === c.sessionId;
	const shownLast =
		c.previousSessionId !== null && c.shownSessionId === c.previousSessionId;
	return !(pitchesRest(c) || (shownLast && !shownThis));
}
