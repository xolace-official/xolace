import type { Id } from "@xolace/backend/dataModel";
import { describe, expect, it } from "vitest";
import {
	afterErased,
	afterStart,
	type KeptWords,
	keptWordsFor,
	nothingKept,
	validKeptWords,
	withChange,
	wordsKept,
} from "./words-keep";
import { NO_WORDS } from "./words-model";

const SAVED_AT = 1_000_000;

const A_WORDS: KeptWords = {
	madeFrom: "piece_1" as Id<"pieces">,
	owner: "user_a",
	picked: true,
	savedAt: SAVED_AT,
	words: {
		description: "Rain on a tin roof, slow piano",
		lengthS: 90,
		lyrics: "Hold on",
		lyricsOn: true,
		sections: {
			sections: [
				{ lines: "Hold on", name: "Verse", styles: ["soft"], weight: 2 },
				{ name: "Outro", styles: [], weight: 1 },
			],
			styles: ["piano"],
		},
	},
};

describe("the composer's words kept on the device (#1008)", () => {
	it("reads a well-formed store back as it was", () => {
		expect(validKeptWords(A_WORDS)).toEqual(A_WORDS);
		expect(validKeptWords({ ...A_WORDS, madeFrom: null })).toEqual({
			...A_WORDS,
			madeFrom: null,
		});
	});

	it("starts empty on anything malformed", () => {
		const empty = nothingKept(null);
		const words = A_WORDS.words;
		for (const stored of [
			null,
			"words",
			{ ...A_WORDS, owner: 3 },
			{ ...A_WORDS, savedAt: Number.NaN },
			{ ...A_WORDS, picked: "yes" },
			{ ...A_WORDS, madeFrom: 4 },
			{ ...A_WORDS, words: { ...words, description: 1 } },
			{ ...A_WORDS, words: { ...words, lengthS: Number.POSITIVE_INFINITY } },
			{ ...A_WORDS, words: { ...words, lyricsOn: "on" } },
			{ ...A_WORDS, words: { ...words, sections: { sections: "x" } } },
			{
				...A_WORDS,
				words: {
					...words,
					sections: { sections: [{ name: "Verse", weight: 1 }], styles: [] },
				},
			},
		]) {
			expect(validKeptWords(stored)).toEqual(empty);
		}
	});

	it("never shows them signed out or under another account", () => {
		expect(keptWordsFor(A_WORDS, null)).toEqual(nothingKept(null));
		expect(keptWordsFor(A_WORDS, "user_b")).toEqual(nothingKept("user_b"));
		expect(keptWordsFor(A_WORDS, "user_a")).toBe(A_WORDS);
	});

	it("shows the same empty words each time, so a selector stays stable", () => {
		expect(keptWordsFor(A_WORDS, "user_b").words).toBe(NO_WORDS);
	});

	it("keeps a change, stamped with when, for its owner", () => {
		const next = withChange(A_WORDS, "user_a", SAVED_AT + 5, (s) => ({
			words: { ...s.words, description: "Waves" },
		}));
		expect(next).toEqual({
			...A_WORDS,
			savedAt: SAVED_AT + 5,
			words: { ...A_WORDS.words, description: "Waves" },
		});
	});

	it("drops A's words when B writes on the same device", () => {
		const next = withChange(A_WORDS, "user_b", SAVED_AT + 5, () => ({
			picked: true,
		}));
		expect(next).toEqual({
			...nothingKept("user_b"),
			picked: true,
			savedAt: SAVED_AT + 5,
		});
	});

	it("drops them once a wipe or deletion began after they were saved", () => {
		expect(afterErased(A_WORDS, SAVED_AT + 1, 0)).toEqual(
			nothingKept("user_a")
		);
	});

	it("keeps them when the erasing came before them, or never came", () => {
		expect(afterErased(A_WORDS, SAVED_AT - 1, 0)).toBe(A_WORDS);
		expect(afterErased(A_WORDS, SAVED_AT, 0)).toBe(A_WORDS);
		expect(afterErased(A_WORDS, null, 0)).toBe(A_WORDS);
	});

	it("places the erasing on the phone's clock, fast or slow", () => {
		const TEN_MIN = 600_000;
		// A phone 10 min fast: Xolace's clock is 10 min behind it, and the
		// words were saved a minute before the wipe.
		const wipeOnFast = SAVED_AT - TEN_MIN + 60_000;
		expect(afterErased(A_WORDS, wipeOnFast, -TEN_MIN)).toEqual(
			nothingKept("user_a")
		);
		// A phone 10 min slow: the words were saved a minute after the wipe.
		const wipeOnSlow = SAVED_AT + TEN_MIN - 60_000;
		expect(afterErased(A_WORDS, wipeOnSlow, TEN_MIN)).toBe(A_WORDS);
	});

	it("clears the words a piece started from, keeping the length and Lyrics chip", () => {
		const next = afterStart(A_WORDS, "user_a", SAVED_AT + 5);
		expect(next).toEqual({
			...A_WORDS,
			madeFrom: null,
			savedAt: SAVED_AT + 5,
			words: { ...A_WORDS.words, description: "", lyrics: "", sections: null },
		});
		expect(wordsKept(next)).toBe(false);
	});

	it("says whether there are words worth checking against the server", () => {
		expect(wordsKept(A_WORDS)).toBe(true);
		expect(wordsKept(nothingKept("user_a"))).toBe(false);
		expect(
			wordsKept({
				...nothingKept("user_a"),
				words: { ...NO_WORDS, lyrics: "Hold on" },
			})
		).toBe(true);
	});
});
