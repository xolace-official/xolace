import { describe, expect, it } from "vitest";
import { chooseGiftOffer, type GiftOfferInput } from "./gift-offer-policy";

const NOW = 1_700_000_000_000;

const base = (over: Partial<GiftOfferInput> = {}): GiftOfferInput => ({
	ageStatus: "adult",
	candidates: ["letter_sent"],
	completedSessions: 1,
	dismissalCount: 0,
	holidayWindow: false,
	lastShownAt: null,
	now: NOW,
	safeguardActive: false,
	shownLastSession: false,
	shownThisSession: false,
	...over,
});

describe("chooseGiftOffer", () => {
	it("vetoes on an active safeguard regardless of every other input", () => {
		expect(
			chooseGiftOffer(
				base({
					candidates: ["letter_sent", "gifting_season"],
					holidayWindow: true,
					safeguardActive: true,
				})
			)
		).toEqual({ reason: "safeguard", show: false });
	});

	it("never offers to anyone under 18", () => {
		expect(chooseGiftOffer(base({ ageStatus: "13_17" }))).toEqual({
			reason: "under_18",
			show: false,
		});
		expect(chooseGiftOffer(base({ ageStatus: "under_13" }))).toEqual({
			reason: "under_18",
			show: false,
		});
	});

	it("never offers while the age is unknown, since they may be a minor", () => {
		expect(chooseGiftOffer(base({ ageStatus: "unknown" }))).toEqual({
			reason: "age_unknown",
			show: false,
		});
	});
});
