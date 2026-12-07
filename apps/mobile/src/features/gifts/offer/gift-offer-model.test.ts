import type { Id } from "@xolace/backend/dataModel";
import { describe, expect, it } from "vitest";
import { GIFT_OFFER_COPY } from "./copy";
import {
	dueGiftOffer,
	type GiftOfferContext,
	giftOfferLine,
	offerMayStay,
	offerPathOpen,
} from "./gift-offer-model";

const NOW = 1_700_000_000_000;
/** A session id, as the server would send it. */
const session = (id: string) => id as Id<"sessions">;

const context = (over: Partial<GiftOfferContext> = {}): GiftOfferContext => ({
	ageStatus: "adult",
	candidates: ["letter_sent"],
	completedSessions: 2,
	dismissalCount: 0,
	holidayWindow: false,
	lastShownAt: null,
	lastShownSessionId: null,
	now: NOW,
	previousSessionId: session("s1"),
	safeguardActive: false,
	season: null,
	sessionId: session("s2"),
	...over,
});

describe("dueGiftOffer", () => {
	it("is due at an open moment", () => {
		expect(dueGiftOffer(context(), null)).toEqual({
			moment: "letter_sent",
			season: null,
		});
	});

	it("carries the season for the season's own words", () => {
		expect(
			dueGiftOffer(
				context({
					candidates: ["gifting_season"],
					season: "december_holidays",
				}),
				null
			)
		).toEqual({ moment: "gifting_season", season: "december_holidays" });
	});

	it("waits for the server's facts", () => {
		expect(dueGiftOffer(undefined, null)).toBeNull();
	});

	it("isn't due in a session where the Plus offer showed, or the one after", () => {
		expect(dueGiftOffer(context(), "s2")).toBeNull();
		expect(dueGiftOffer(context(), "s1")).toBeNull();
		expect(dueGiftOffer(context(), "s0")).not.toBeNull();
	});

	it("isn't due in the session after a gift offer showed", () => {
		expect(
			dueGiftOffer(context({ lastShownSessionId: session("s1") }), null)
		).toBeNull();
	});

	it("is never due for someone under 18", () => {
		expect(dueGiftOffer(context({ ageStatus: "13_17" }), null)).toBeNull();
	});
});

describe("offerPathOpen", () => {
	it("shows only on Today, Letters and You, never over a sheet", () => {
		expect(offerPathOpen("/today", false)).toBe(true);
		expect(offerPathOpen("/letters", false)).toBe(true);
		expect(offerPathOpen("/you", false)).toBe(true);
		expect(offerPathOpen("/today", true)).toBe(false);
		expect(offerPathOpen("/talk", false)).toBe(false);
		expect(offerPathOpen("/upgrade", false)).toBe(false);
		expect(offerPathOpen("/settings/gifts", false)).toBe(false);
	});
});

describe("offerMayStay", () => {
	it("keeps a card on screen only on those places, with no safeguard active", () => {
		expect(offerMayStay(true, false)).toBe(true);
		expect(offerMayStay(false, false)).toBe(false);
		expect(offerMayStay(true, true)).toBe(false);
	});
});

describe("giftOfferLine", () => {
	it("speaks to each moment", () => {
		const C = GIFT_OFFER_COPY;
		expect(giftOfferLine({ moment: "letter_sent", season: null })).toBe(
			C.letter
		);
		expect(giftOfferLine({ moment: "paid_recently", season: null })).toBe(
			C.paid
		);
		expect(
			giftOfferLine({ moment: "gifting_season", season: "mothers_day" })
		).toBe(C.season.mothers_day);
	});
});
