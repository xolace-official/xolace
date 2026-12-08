import { describe, expect, it } from "vitest";
import { HEAVY, MUSIC, SPOKEN } from "./dev/fixtures";
import { playerStatus, toPlayerTrack } from "./player-model";

describe("the track", () => {
	it("shows the attribution, or the crisis line on a tier-4 track", () => {
		expect(toPlayerTrack(MUSIC).attribution).toBe(MUSIC.attributionText);
		expect(toPlayerTrack(SPOKEN).attribution).toBeUndefined();
		expect(toPlayerTrack(HEAVY).crisis).toBe(true);
	});
});

describe("the status", () => {
	it("gates before anything loads", () => {
		expect(playerStatus({ error: true, plus: "free", track: undefined })).toBe(
			"gated"
		);
	});

	it("loads, never gates, while Xolace+ loads", () => {
		expect(playerStatus({ error: true, plus: "loading", track: {} })).toBe(
			"loading"
		);
	});
});
