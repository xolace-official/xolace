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
});
