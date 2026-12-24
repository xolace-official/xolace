import { describe, expect, it } from "vitest";
import { admitCorrection, soundsLikeCorrection } from "./correctionPolicy";

describe("a feeling that sounds like a correction", () => {
	it.each([
		["I'm not sad anymore, actually.", "They are happy now."],
		["Actually Sundays aren't hard now.", "Sundays are fine for them."],
		[
			"No, I wasn't anxious about it, I was angry.",
			"They were angry about it.",
		],
	])("passes the cue check, and is still never kept: %s", (words, text) => {
		expect(soundsLikeCorrection(words)).toBe(true);
		expect(
			admitCorrection(
				{
					item: {
						importance: 0.5,
						text: "Sundays are hard for them.",
						type: "fact",
					},
					quote: words,
					text,
				},
				{ crisis: false, peopleOnly: false, text: words },
				[]
			)
		).toBeNull();
	});
});
