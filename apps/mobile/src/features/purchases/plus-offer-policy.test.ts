import { describe, expect, it } from "vitest";
import { choosePlusOffer, type PlusOfferInput } from "./plus-offer-policy";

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
});
