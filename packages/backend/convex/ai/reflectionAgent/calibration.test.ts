import { describe, expect, it } from "vitest";
import {
	type CalibrationSignals,
	computeCalibration,
	deriveCalibrationSignals,
} from "./calibrationSignals";

/** A signal with no evidence — every derivation should stay silent. */
const empty: CalibrationSignals = {
	lengthConfirmed: [],
	lengthMissed: [],
	mood: { heavier: 0, lighter: 0, same: 0 },
	outcomes: { confirmed: 0, gave_up: 0, refined: 0 },
	toneOutcomes: {},
};

describe("computeCalibration", () => {
	it("returns null below the minimum outcome sample", () => {
		expect(
			computeCalibration({
				...empty,
				outcomes: { confirmed: 3, gave_up: 0, refined: 1 },
			})
		).toBeNull();
	});

	it("returns null when there is nothing conclusive to say", () => {
		// 5 outcomes, ~0.6 confirm rate (between the 0.4 and 0.7 thresholds),
		// no length/tone/mood signal → no directive.
		expect(
			computeCalibration({
				...empty,
				outcomes: { confirmed: 3, gave_up: 0, refined: 2 },
			})
		).toBeNull();
	});
});

describe("deriveCalibrationSignals", () => {
	it("tallies outcomes and ignores abandoned sessions", () => {
		const s = deriveCalibrationSignals([
			{ confirmationState: "confirmed", mirrorText: "a" },
			{ confirmationState: "refined", mirrorText: "bb" },
			{ confirmationState: "gave_up", mirrorText: "ccc" },
			{ confirmationState: "abandoned", mirrorText: "dddd" },
			{ confirmationState: undefined, mirrorText: "never" },
		]);
		expect(s.outcomes).toEqual({ confirmed: 1, gave_up: 1, refined: 1 });
	});

	it("counts only conclusive post-session moods", () => {
		const s = deriveCalibrationSignals([
			{ confirmationState: "confirmed", postSessionMood: "lighter" },
			{ confirmationState: "confirmed", postSessionMood: "heavier" },
			{ confirmationState: "confirmed", postSessionMood: "unsure" },
		]);
		expect(s.mood).toEqual({ heavier: 1, lighter: 1, same: 0 });
	});
});
