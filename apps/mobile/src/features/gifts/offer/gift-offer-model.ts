import {
	chooseGiftOffer,
	type GiftOfferFacts,
	type GiftOfferMoment,
	offerBudget,
} from "@/features/purchases/gift-offer-policy";
import { GIFT_OFFER_COPY } from "./copy";

/** `gifts.offer.context` (#1035): what the server says the decision needs. */
export type GiftOfferContext = GiftOfferFacts;
export type GiftingSeason = NonNullable<GiftOfferContext["season"]>;

export interface DueGiftOffer {
	moment: GiftOfferMoment;
	season: GiftingSeason | null;
}

/**
 * The gift offer due now, or null. `plusShownSessionId` is the session the
 * Plus offer last showed in (the phone remembers it): the two share one budget.
 */
export function dueGiftOffer(
	context: GiftOfferContext | undefined,
	plusShownSessionId: string | null
): DueGiftOffer | null {
	if (context === undefined) {
		return null;
	}
	const decision = chooseGiftOffer({
		...context,
		...offerBudget({
			giftShownSessionId: context.lastShownSessionId,
			plusShownSessionId,
			previousSessionId: context.previousSessionId,
			sessionId: context.sessionId,
		}),
	});
	return decision.show
		? { moment: decision.moment, season: context.season }
		: null;
}

/**
 * Where the card may show: the calm places someone lands after sending a
 * letter or on opening the app. Never mid-talk, on a paywall or over a sheet.
 */
const OFFER_PATHS: ReadonlySet<string> = new Set([
	"/today",
	"/letters",
	"/you",
]);

export const offerPathOpen = (pathname: string, presented: boolean): boolean =>
	!presented && OFFER_PATHS.has(pathname);

/**
 * Whether a card already on screen may stay: only while they're still on
 * one of those places and no safeguard is active. Otherwise it leaves at
 * once, a dismissal unless they tapped it.
 */
export const offerMayStay = (
	pathOpen: boolean,
	safeguardActive: boolean
): boolean => pathOpen && !safeguardActive;

/** The card's line for its moment. */
export function giftOfferLine({ moment, season }: DueGiftOffer): string {
	const C = GIFT_OFFER_COPY;
	if (moment === "letter_sent") {
		return C.letter;
	}
	if (moment === "paid_recently" || season === null) {
		return C.paid;
	}
	return C.season[season];
}
