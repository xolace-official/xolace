import { describe, expect, it } from "vitest";
import { playbackLevels } from "./playback-level";

describe("playbackLevels", () => {
	it("stops at the end of this play with End of track, even on Repeat", () => {
		const levels = playbackLevels(
			{ loop: true, volume: 1 },
			{ stopAtEnd: true }
		);
		expect(levels.native.loop).toBe(false);
		expect(levels.shown.loop).toBe(true);
	});
});
