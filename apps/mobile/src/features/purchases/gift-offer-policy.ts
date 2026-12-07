import type { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";

/**
 * The gift offer's decision (#1035): whether Xolace invites the user, inside
 * the app, to give a gift. It sits beside the Plus offer's (`plus-offer-policy.ts`)
 * and shares its budget: at most one offer of either kind per session, never
 * in two sessions in a row, never while a safeguard is active. Its own facts
 * come from the server (`gifts.offer.context`), so they survive a reinstall.
 *
 * Never outreach, never under 18. The paywall link, the pack sheet's link
 * and the settings rows aren't offers and never reach this.
 */

/** `gifts.offer.context`: the server's facts for the decision, typed by its validator. */
export type GiftOfferFacts = FunctionReturnType<typeof api.gifts.offer.context>;
export type GiftOfferMoment = GiftOfferFacts["candidates"][number];
export type GiftOfferAge = GiftOfferFacts["ageStatus"];

const DAY_MS = 24 * 60 * 60 * 1000;
export const GIFT_OFFER_GAP_MS = 30 * DAY_MS;
export const GIFT_OFFER_DISMISSAL_LIMIT = 2;

export type GiftOfferDecision =
	| {
			show: false;
			reason:
				| "safeguard"
				| "under_18"
				| "age_unknown"
				| "no_session"
				| "session_cap"
				| "back_to_back"
				| "stopped"
				| "gap"
				| "no_candidate";
	  }
	| { show: true; moment: GiftOfferMoment };

export type GiftOfferInput = {
	/** The moments open now, best first. */
	candidates: GiftOfferMoment[];
	safeguardActive: boolean;
	ageStatus: GiftOfferAge;
	completedSessions: number;
	/** An offer of either kind already showed in the session in play. */
	shownThisSession: boolean;
	/** An offer of either kind showed in the session before it. */
	shownLastSession: boolean;
	lastShownAt: number | null;
	dismissalCount: number;
	/** The December holidays: the one window where the stop after two dismissals lifts. */
	holidayWindow: boolean;
	now: number;
};

export function chooseGiftOffer(input: GiftOfferInput): GiftOfferDecision {
	if (input.safeguardActive) {
		return { reason: "safeguard", show: false };
	}
	if (input.ageStatus === "under_13" || input.ageStatus === "13_17") {
		return { reason: "under_18", show: false };
	}
	// No declared age could be a minor: never prompt them to spend money.
	if (input.ageStatus === "unknown") {
		return { reason: "age_unknown", show: false };
	}
	if (input.completedSessions < 1) {
		return { reason: "no_session", show: false };
	}
	if (input.shownThisSession) {
		return { reason: "session_cap", show: false };
	}
	if (input.shownLastSession) {
		return { reason: "back_to_back", show: false };
	}
	if (
		input.dismissalCount >= GIFT_OFFER_DISMISSAL_LIMIT &&
		!input.holidayWindow
	) {
		return { reason: "stopped", show: false };
	}
	if (
		input.lastShownAt !== null &&
		input.now - input.lastShownAt < GIFT_OFFER_GAP_MS
	) {
		return { reason: "gap", show: false };
	}
	const [moment] = input.candidates;
	if (moment === undefined) {
		return { reason: "no_candidate", show: false };
	}
	return { moment, show: true };
}

/**
 * The budget both offers share: whether a Plus offer (remembered on the
 * phone) or a gift offer (on the account) showed in the session in play or
 * the one before it.
 */
export function offerBudget({
	sessionId,
	previousSessionId,
	plusShownSessionId,
	giftShownSessionId,
}: {
	sessionId: string | null;
	previousSessionId: string | null;
	plusShownSessionId: string | null;
	giftShownSessionId: string | null;
}): { shownThisSession: boolean; shownLastSession: boolean } {
	const shownIn = (id: string | null) =>
		id !== null && (plusShownSessionId === id || giftShownSessionId === id);
	return {
		shownLastSession: shownIn(previousSessionId),
		shownThisSession: shownIn(sessionId),
	};
}
