import { describe, expect, it } from "vitest";
import {
	mayOfferDailyQuote,
	OFFER_SLOT,
	offerAnswer,
} from "@/features/quotes/offer/daily-quote-offer";

const fresh = { blocked: false, chosen: false, seen: false } as const;

describe("mayOfferDailyQuote", () => {
	it("never offers once a choice is on the server: the daily quote on, or Not now", () => {
		expect(mayOfferDailyQuote({ ...fresh, chosen: true })).toBe(false);
	});

	it("never offers when the phone has denied notifications", () => {
		expect(mayOfferDailyQuote({ ...fresh, blocked: true })).toBe(false);
	});

	it("waits for preferences and the permission check", () => {
		expect(mayOfferDailyQuote({ ...fresh, chosen: undefined })).toBe(false);
		expect(mayOfferDailyQuote({ ...fresh, blocked: undefined })).toBe(false);
	});
});

describe("offerAnswer", () => {
	it("records Not now as off, so it isn't asked again", () => {
		expect(offerAnswer(null)).toEqual({ enabled: false, slot: OFFER_SLOT });
	});
});
