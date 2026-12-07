import { describe, expect, it } from "vitest";
import {
	buildAccumulatedInput,
	entryForAi,
	ownWords,
	writtenSoFar,
} from "./accumulatedInput";

describe("buildAccumulatedInput", () => {
	it("returns the raw input unchanged when no turn added text", () => {
		expect(
			buildAccumulatedInput("i feel off", [
				{ turnNumber: 1, userFeedback: "not_quite" },
				{ turnNumber: 2, userFeedback: "not_quite", userInput: "   " },
			])
		).toBe("i feel off");
	});
});

describe("entryForAi (B10)", () => {
	it("is their text, untouched, when no words were picked", () => {
		expect(
			entryForAi({ entryType: "open_prompt", rawInput: "i feel off" })
		).toBe("i feel off");
		expect(
			entryForAi({
				entryType: "open_prompt",
				rawInput: "i feel off",
				textures: [],
			})
		).toBe("i feel off");
		// An older words-only build stored the joined words and sent no textures.
		expect(
			entryForAi({ entryType: "word_cloud", rawInput: "heavy, restless" })
		).toBe("heavy, restless");
	});
});

describe("ownWords (B10)", () => {
	it("is what they wrote or said, and nothing for a words-only entry", () => {
		expect(ownWords({ entryType: "open_prompt", rawInput: "so tired" })).toBe(
			"so tired"
		);
		expect(ownWords({ entryType: "guided_entry", rawInput: "so tired" })).toBe(
			"so tired"
		);
		// Joined picked words, from any build, are never quotable.
		expect(
			ownWords({ entryType: "word_cloud", rawInput: "heavy, tight" })
		).toBe("");
	});
});

describe("refinement turns' own words (B10)", () => {
	const turns = [
		{ turnNumber: 1, userFeedback: "not_quite" },
		{ turnNumber: 2, userFeedback: "say_more", userInput: "  my brother  " },
	];

	it("counts the entry's own words and every turn's, never labels or picked words", () => {
		expect(
			writtenSoFar(
				{
					entryType: "guided_entry",
					rawInput: "work again",
					textures: ["heavy"],
				},
				turns
			)
		).toBe("work again".length + "my brother".length);
	});
});
