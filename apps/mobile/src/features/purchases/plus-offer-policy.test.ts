import { describe, expect, it } from "vitest";
import {
	choosePlusOffer,
	type PitchContext,
	PLUS_OFFER_COOLDOWN_MS,
	PLUS_OFFER_FULL_STOP_MS,
	type PlusOfferInput,
	pitchAllowed,
} from "./plus-offer-policy";

const NOW = 1_700_000_000_000;

const base = (over: Partial<PlusOfferInput> = {}): PlusOfferInput => ({
	candidates: [1],
	now: NOW,
	safeguardActive: false,
	surface: "session_close",
	...over,
});

describe("choosePlusOffer", () => {
	it("vetoes on an active safeguard flow regardless of every other input", () => {
		expect(
			choosePlusOffer(
				base({
					candidates: [1, 2, 3, 4, 5],
					registerComplaint: true,
					safeguardActive: true,
					userInitiated: true,
				})
			)
		).toEqual({ reason: "safeguard", show: false });
	});

	it("holds a dismissed surface for seven days, then offers it again", () => {
		const dismissed = {
			lastDismissedAt: { session_close: NOW - PLUS_OFFER_COOLDOWN_MS + 1 },
		};
		expect(choosePlusOffer(base(dismissed))).toEqual({
			reason: "cooldown",
			show: false,
		});
		expect(
			choosePlusOffer(
				base({
					lastDismissedAt: { session_close: NOW - PLUS_OFFER_COOLDOWN_MS },
				})
			)
		).toEqual({ moment: 1, show: true, variant: "default" });
	});

	it("silences every moment at a dismissed surface, not just the one dismissed", () => {
		expect(
			choosePlusOffer(
				base({ candidates: [1, 4, 5], lastDismissedAt: { session_close: NOW } })
			)
		).toEqual({ reason: "cooldown", show: false });
	});

	it("still offers at another surface while one is cooling down", () => {
		expect(
			choosePlusOffer(
				base({
					candidates: [3],
					lastDismissedAt: { session_close: NOW },
					surface: "profile_insight",
				})
			)
		).toEqual({ moment: 3, show: true, variant: "default" });
	});

	it("stops every surface for thirty days after three lifetime dismissals", () => {
		expect(
			choosePlusOffer(
				base({ candidates: [1, 2, 3], dismissalCount: 3, fullStopSince: NOW })
			)
		).toEqual({ reason: "full_stop", show: false });
	});

	it("lifts the full stop once the thirty days are up", () => {
		expect(
			choosePlusOffer(
				base({
					dismissalCount: 3,
					fullStopSince: NOW - PLUS_OFFER_FULL_STOP_MS,
				})
			)
		).toEqual({ moment: 1, show: true, variant: "default" });
	});

	it("treats a missing full-stop timestamp as no stop at all", () => {
		expect(
			choosePlusOffer(base({ dismissalCount: 5, fullStopSince: null }))
		).toEqual({ moment: 1, show: true, variant: "default" });
	});

	it("does not stop before the third dismissal", () => {
		expect(
			choosePlusOffer(base({ dismissalCount: 2, fullStopSince: NOW }))
		).toEqual({
			moment: 1,
			show: true,
			variant: "default",
		});
	});
});

describe("pitchAllowed", () => {
	const quiet: PitchContext = {
		dismissalCount: 0,
		fullStopSince: null,
		lastDismissedAt: undefined,
		now: NOW,
		previousSessionId: "s1",
		safeguardActive: false,
		sessionId: "s2",
		shownSessionId: null,
	};

	it("never sells during a safeguard", () => {
		expect(pitchAllowed({ ...quiet, safeguardActive: true })).toBe(false);
	});

	it("never shows two sessions running, but keeps this session's", () => {
		expect(pitchAllowed({ ...quiet, shownSessionId: "s1" })).toBe(false);
		expect(pitchAllowed({ ...quiet, shownSessionId: "s2" })).toBe(true);
	});

	it("shares its budget with the gift offer (#1035)", () => {
		expect(pitchAllowed({ ...quiet, giftShownSessionId: "s2" })).toBe(false);
		expect(pitchAllowed({ ...quiet, giftShownSessionId: "s1" })).toBe(false);
		expect(pitchAllowed({ ...quiet, giftShownSessionId: "s0" })).toBe(true);
	});

	it("rests a week after a dismissal, and a month after three", () => {
		const day = 24 * 60 * 60 * 1000;
		expect(pitchAllowed({ ...quiet, lastDismissedAt: NOW - day })).toBe(false);
		expect(
			pitchAllowed({ ...quiet, lastDismissedAt: NOW - PLUS_OFFER_COOLDOWN_MS })
		).toBe(true);
		const stopped = { ...quiet, dismissalCount: 3, fullStopSince: NOW - day };
		expect(pitchAllowed(stopped)).toBe(false);
		expect(
			pitchAllowed({ ...stopped, fullStopSince: NOW - PLUS_OFFER_FULL_STOP_MS })
		).toBe(true);
	});
});
