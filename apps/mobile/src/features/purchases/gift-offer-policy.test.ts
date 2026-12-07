import { describe, expect, it } from "vitest";
import {
	chooseGiftOffer,
	GIFT_OFFER_GAP_MS,
	type GiftOfferInput,
	offerBudget,
} from "./gift-offer-policy";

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
	it("offers the best open moment", () => {
		expect(
			chooseGiftOffer(base({ candidates: ["gifting_season", "paid_recently"] }))
		).toEqual({ moment: "gifting_season", show: true });
	});

	it.each(["letter_sent", "paid_recently", "gifting_season"] as const)(
		"offers at the %s moment",
		(moment) => {
			expect(chooseGiftOffer(base({ candidates: [moment] }))).toEqual({
				moment,
				show: true,
			});
		}
	);

	it("offers nothing when no moment is open", () => {
		expect(chooseGiftOffer(base({ candidates: [] }))).toEqual({
			reason: "no_candidate",
			show: false,
		});
	});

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

	it("never offers before the first completed session", () => {
		expect(
			chooseGiftOffer(
				base({ candidates: ["gifting_season"], completedSessions: 0 })
			)
		).toEqual({ reason: "no_session", show: false });
	});

	it("shares the session cap with the Plus offer", () => {
		expect(chooseGiftOffer(base({ shownThisSession: true }))).toEqual({
			reason: "session_cap",
			show: false,
		});
	});

	it("never offers in two sessions in a row, of either kind", () => {
		expect(chooseGiftOffer(base({ shownLastSession: true }))).toEqual({
			reason: "back_to_back",
			show: false,
		});
	});

	it("waits thirty days after the last gift offer, then offers again", () => {
		expect(
			chooseGiftOffer(base({ lastShownAt: NOW - GIFT_OFFER_GAP_MS + 1 }))
		).toEqual({ reason: "gap", show: false });
		expect(
			chooseGiftOffer(base({ lastShownAt: NOW - GIFT_OFFER_GAP_MS }))
		).toEqual({ moment: "letter_sent", show: true });
	});

	it("keeps the thirty-day gap in the holiday window too", () => {
		expect(
			chooseGiftOffer(
				base({
					candidates: ["gifting_season"],
					holidayWindow: true,
					lastShownAt: NOW - 1,
				})
			)
		).toEqual({ reason: "gap", show: false });
	});

	it("stops for good after two dismissals", () => {
		expect(chooseGiftOffer(base({ dismissalCount: 1 }))).toEqual({
			moment: "letter_sent",
			show: true,
		});
		expect(chooseGiftOffer(base({ dismissalCount: 2 }))).toEqual({
			reason: "stopped",
			show: false,
		});
		expect(
			chooseGiftOffer(
				base({ dismissalCount: 2, lastShownAt: NOW - 400 * 86_400_000 })
			)
		).toEqual({ reason: "stopped", show: false });
	});

	it("lifts that stop in the yearly holiday window", () => {
		expect(
			chooseGiftOffer(
				base({
					candidates: ["gifting_season"],
					dismissalCount: 5,
					holidayWindow: true,
				})
			)
		).toEqual({ moment: "gifting_season", show: true });
	});
});

describe("offerBudget", () => {
	const S1 = "session-1";
	const S2 = "session-2";

	it("counts a Plus offer shown in the session in play", () => {
		expect(
			offerBudget({
				giftShownSessionId: null,
				plusShownSessionId: S2,
				previousSessionId: S1,
				sessionId: S2,
			})
		).toEqual({ shownLastSession: false, shownThisSession: true });
	});

	it("counts a gift offer shown in the session before", () => {
		expect(
			offerBudget({
				giftShownSessionId: S1,
				plusShownSessionId: null,
				previousSessionId: S1,
				sessionId: S2,
			})
		).toEqual({ shownLastSession: true, shownThisSession: false });
	});

	it("counts nothing with no session yet", () => {
		expect(
			offerBudget({
				giftShownSessionId: null,
				plusShownSessionId: null,
				previousSessionId: null,
				sessionId: null,
			})
		).toEqual({ shownLastSession: false, shownThisSession: false });
	});
});
