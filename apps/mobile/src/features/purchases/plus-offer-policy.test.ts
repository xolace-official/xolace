import { describe, expect, it } from "vitest";
import { type PitchContext, pitchAllowed } from "./plus-offer-policy";

const NOW = 1_700_000_000_000;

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
});
