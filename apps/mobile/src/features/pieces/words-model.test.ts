import { describe, expect, it } from "vitest";
import { PIECES_COPY as C } from "./copy";
import { reuseWords } from "./words-model";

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
