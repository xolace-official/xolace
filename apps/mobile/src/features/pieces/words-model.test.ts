import { describe, expect, it } from "vitest";
import { PIECES_COPY as C } from "./copy";
import { refusedCard, reuseWords } from "./words-model";

describe("C.released: what a failed card says came back (#998)", () => {
	it("names the credits given back", () => {
		expect(C.released(200)).toBe("Your 200 credits are back");
		expect(C.released(1200)).toBe("Your 1,200 credits are back");
	});
});

describe("reuseWords: 'Use these words' on a failed card (#998)", () => {
	const failed = { description: "soft rain, slow piano", lengthS: 120 };

	it("puts the words and length back exactly into an empty composer", () => {
		expect(reuseWords({ description: "", lengthS: 60 }, failed)).toEqual({
			ask: false,
			words: { description: "soft rain, slow piano", lengthS: 120 },
		});
		expect(reuseWords({ description: "  \n", lengthS: 60 }, failed).ask).toBe(
			false
		);
	});

	it("asks before replacing words the maker is writing", () => {
		expect(
			reuseWords({ description: "a brass band at dawn", lengthS: 60 }, failed)
		).toEqual({
			ask: true,
			words: { description: "soft rain, slow piano", lengthS: 120 },
		});
	});

	it("doesn't ask when the composer already holds the same words", () => {
		expect(
			reuseWords({ description: "soft rain, slow piano", lengthS: 30 }, failed)
				.ask
		).toBe(false);
	});
});

describe("refusedCard: what a card ElevenLabs turned away offers (#999)", () => {
	const words = { description: "in the style of a famous band", lengthS: 120 };

	it("names, with a suggestion: the line, the suggestion, Use this and Edit mine", () => {
		expect(
			refusedCard({
				...words,
				refusal: {
					kind: "names",
					suggestion: "warm indie rock, jangly guitars",
				},
			})
		).toEqual({
			choices: [
				{
					id: "use",
					label: "Use this",
					words: {
						description: "warm indie rock, jangly guitars",
						lengthS: 120,
					},
				},
				{ id: "edit", label: "Edit mine", words },
			],
			line: "Our music partner can't use the names of artists, songs or labels, or lines from existing songs. Here's a version that should work:",
			suggestion: "warm indie rock, jangly guitars",
		});
	});

	it("names, without a suggestion: why, and the maker's words to edit", () => {
		expect(refusedCard({ ...words, refusal: { kind: "names" } })).toEqual({
			choices: [{ id: "edit", label: "Edit mine", words }],
			line: "Our music partner can't use the names of artists, songs or labels, or lines from existing songs.",
		});
	});

	it("harmful reads as a content refusal, never a crisis", () => {
		expect(refusedCard({ ...words, refusal: { kind: "harmful" } })).toEqual({
			choices: [{ id: "edit", label: "Edit mine", words }],
			line: "I can't make a piece from these words. Change anything you like and try again. Nothing was charged.",
		});
	});

	it("harmful with a suggestion: the content line, the suggestion, Use this and Edit mine", () => {
		expect(
			refusedCard({
				...words,
				refusal: { kind: "harmful", suggestion: "a calm string piece" },
			})
		).toEqual({
			choices: [
				{
					id: "use",
					label: "Use this",
					words: { description: "a calm string piece", lengthS: 120 },
				},
				{ id: "edit", label: "Edit mine", words },
			],
			line: "I can't make a piece from these words. Change anything you like and try again. Nothing was charged.",
			suggestion: "a calm string piece",
		});
	});
});
