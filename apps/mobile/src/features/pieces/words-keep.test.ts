import type { Id } from "@xolace/backend/dataModel";
import { describe, expect, it } from "vitest";
import {
	afterErased,
	type KeptWords,
	keptWordsFor,
	nothingKept,
	validKeptWords,
	withChange,
} from "./words-keep";

const SAVED_AT = 1_000_000;

const A_WORDS: KeptWords = {
	madeFrom: "piece_1" as Id<"pieces">,
	owner: "user_a",
	picked: true,
	savedAt: SAVED_AT,
	savedOffset: null,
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

	it("drops A's words when B writes on the same device", () => {
		const at = { now: SAVED_AT + 5, offset: null };
		const next = withChange(A_WORDS, "user_b", at, () => ({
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

	it("places words by the offset they were saved with, not the one now", () => {
		const TEN_MIN = 600_000;
		// Saved a minute after the wipe on a phone in step with Xolace, whose
		// clock was then moved 10 min on: the offset now is 10 min behind.
		const after = { ...A_WORDS, savedOffset: 0 };
		expect(afterErased(after, SAVED_AT - 60_000, -TEN_MIN)).toBe(after);
		// Saved a minute before the wipe, then the clock moved 10 min back.
		const before = { ...A_WORDS, savedOffset: 0 };
		expect(afterErased(before, SAVED_AT + 60_000, TEN_MIN)).toEqual(
			nothingKept("user_a")
		);
		// With their own offset they need no trip to the server at all.
		expect(afterErased(before, SAVED_AT + 60_000, null)).toEqual(
			nothingKept("user_a")
		);
	});

	it("keeps words saved with no offset until one is known", () => {
		expect(afterErased(A_WORDS, SAVED_AT + 1, null)).toBe(A_WORDS);
	});

	it("reads words kept before offsets were saved as saved with none", () => {
		const { savedOffset: _, ...old } = A_WORDS;
		expect(validKeptWords(old)).toEqual(A_WORDS);
		expect(validKeptWords({ ...A_WORDS, savedOffset: 90_000 })).toEqual({
			...A_WORDS,
			savedOffset: 90_000,
		});
	});
});
