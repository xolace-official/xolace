import { describe, expect, it } from "vitest";
import { currentRow, lyricRows, lyricsMeasure } from "./lyrics-model";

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

	it("ends a row with its sentence, pause or not", () => {
		const words = sung(
			["I'm", 0, 200],
			["here.", 250, 600],
			["Still", 650, 900],
			["here!", 950, 1300],
			["Breathe", 1350, 1700]
		);
		expect(lyricRows(words).map((r) => r.text)).toEqual([
			"I'm here.",
			"Still here!",
			"Breathe",
		]);
	});

	it("splits a long run before it outgrows a row", () => {
		const run =
			"and I keep on walking down the quiet road until the morning comes around again";
		const words = run
			.split(" ")
			.map((word, i): [string, number, number] => [
				word,
				i * 300,
				i * 300 + 250,
			]);
		expect(lyricRows(sung(...words)).map((r) => r.text)).toEqual([
			"and I keep on walking down",
			"the quiet road until the",
			"morning comes around again",
		]);
	});

	it("splits a phrase just past a row into even halves, not a row and an orphan", () => {
		const words = "Hold on to the quiet in the morning"
			.split(" ")
			.map((word, i): [string, number, number] => [
				word,
				i * 300,
				i * 300 + 250,
			]);
		expect(lyricRows(sung(...words)).map((r) => r.text)).toEqual([
			"Hold on to the",
			"quiet in the morning",
		]);
	});

	it("breaks at a clause once the row has some length, never after a short one", () => {
		const words = "Oh, slow rain on the glass, and I stay inside"
			.split(" ")
			.map((word, i): [string, number, number] => [
				word,
				i * 300,
				i * 300 + 250,
			]);
		expect(lyricRows(sung(...words)).map((r) => r.text)).toEqual([
			"Oh, slow rain on the glass,",
			"and I stay inside",
		]);
	});

	it("breaks at a dash or a semicolon as at a comma", () => {
		const words = "I waited by the door — you came back; the night went still"
			.split(" ")
			.map((word, i): [string, number, number] => [
				word,
				i * 300,
				i * 300 + 250,
			]);
		expect(lyricRows(sung(...words)).map((r) => r.text)).toEqual([
			"I waited by the door —",
			"you came back;",
			"the night went still",
		]);
	});

	it("keeps rows shorter when the text is larger", () => {
		const words = "Hold on to the quiet in the morning"
			.split(" ")
			.map((word, i): [string, number, number] => [
				word,
				i * 300,
				i * 300 + 250,
			]);
		expect(lyricRows(sung(...words), 25).map((r) => r.text)).toEqual([
			"Hold on to the",
			"quiet in the morning",
		]);
		expect(lyricRows(sung(...words), 12).map((r) => r.text)).toEqual([
			"Hold on to",
			"the quiet in",
			"the morning",
		]);
	});

	it("trims the words, skips blank ones and ends a row at a line break", () => {
		const words = sung(
			[" Morning", 0, 300],
			["", 300, 320],
			["first\n", 350, 700],
			["Light ", 750, 1000],
			["comes", 1050, 1300]
		);
		expect(lyricRows(words)).toEqual([
			{ endMs: 700, key: "0", startMs: 0, text: "Morning first" },
			{ endMs: 1300, key: "3", startMs: 750, text: "Light comes" },
		]);
	});

	it("ends a row at a line break that comes as a word of its own", () => {
		const words = sung(
			["Morning", 0, 300],
			["first", 350, 700],
			["\n", 700, 700],
			["Light", 750, 1000],
			["comes", 1050, 1300]
		);
		expect(lyricRows(words)).toEqual([
			{ endMs: 700, key: "0", startMs: 0, text: "Morning first" },
			{ endMs: 1300, key: "3", startMs: 750, text: "Light comes" },
		]);
	});

	it("has no rows without words", () => {
		expect(lyricRows([])).toEqual([]);
	});
});

describe("currentRow", () => {
	const rows = lyricRows(
		sung(
			["Morning", 2000, 2400],
			["finds", 2450, 2800],
			["Light", 4000, 4400],
			["comes", 4450, 4800]
		)
	);

	it("is none before the singing starts", () => {
		expect(currentRow(rows, 0)).toBe(-1);
		expect(currentRow(rows, 1999)).toBe(-1);
	});

	it("is the row sung now, held through the pause after it", () => {
		expect(currentRow(rows, 2000)).toBe(0);
		expect(currentRow(rows, 3500)).toBe(0);
		expect(currentRow(rows, 4000)).toBe(1);
	});

	it("stays on the last row once the words are done", () => {
		expect(currentRow(rows, 60_000)).toBe(1);
	});

	it("is none without rows", () => {
		expect(currentRow([], 1000)).toBe(-1);
	});
});

describe("lyricsMeasure", () => {
	it("is the full row and gap at the default text size, or smaller", () => {
		expect(lyricsMeasure(1)).toEqual({ rowChars: 30, rowGap: 14 });
		expect(lyricsMeasure(0.82)).toEqual({ rowChars: 30, rowGap: 14 });
	});

	it("shortens the rows and opens the gap as the text grows", () => {
		expect(lyricsMeasure(1.18)).toEqual({ rowChars: 25, rowGap: 17 });
	});

	it("stops where the lyrics stop growing, at the display type's cap", () => {
		expect(lyricsMeasure(1.25)).toEqual({ rowChars: 24, rowGap: 18 });
		expect(lyricsMeasure(3.1)).toEqual({ rowChars: 24, rowGap: 18 });
	});
});
