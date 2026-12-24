import type { Id } from "@xolace/backend/dataModel";
import { describe, expect, it } from "vitest";
import {
	dueGiftOffer,
	type GiftOfferContext,
	offerMayStay,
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
	it("is never due for someone under 18", () => {
		expect(dueGiftOffer(context({ ageStatus: "13_17" }), null)).toBeNull();
	});
});

describe("offerMayStay", () => {
	it("keeps a card on screen only on those places, with no safeguard active", () => {
		expect(offerMayStay(true, false)).toBe(true);
		expect(offerMayStay(false, false)).toBe(false);
		expect(offerMayStay(true, true)).toBe(false);
	});
});
