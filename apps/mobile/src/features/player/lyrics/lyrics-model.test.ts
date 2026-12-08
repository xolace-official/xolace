import { describe, expect, it } from "vitest";
import { lyricRows } from "./lyrics-model";

/** Words at the given [start, end] ms, as a piece stores its word timestamps. */
const sung = (...words: [string, number, number][]) =>
	words.map(([word, startMs, endMs]) => ({ endMs, startMs, word }));

describe("lyricRows", () => {
	it("starts a new row where the singer pauses", () => {
		const words = sung(
			["Morning", 0, 400],
			["finds", 450, 800],
			["the", 850, 1000],
			["window", 1050, 1500],
			["Light", 2400, 2800],
			["comes", 2850, 3200]
		);
		expect(lyricRows(words)).toEqual([
			{ endMs: 1500, key: "0", startMs: 0, text: "Morning finds the window" },
			{ endMs: 3200, key: "4", startMs: 2400, text: "Light comes" },
		]);
	});

	it("has no rows without words", () => {
		expect(lyricRows([])).toEqual([]);
	});
});
