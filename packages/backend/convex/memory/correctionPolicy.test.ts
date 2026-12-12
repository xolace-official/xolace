/**
 * The correction policy's pure checks (#1082): the cue check that decides
 * whether a free user's words go to the correction read at all, and that a
 * feeling which passes it is still never a correction downstream.
 */
import { describe, expect, it } from "vitest";
import { admitCorrection, soundsLikeCorrection } from "./correctionPolicy";

describe("soundsLikeCorrection", () => {
	it.each([
		"It was my brother who shouted at me at Christmas, not my dad.",
		"Actually, I live in Leeds now.",
		"My sister isn't a nurse, she's a doctor.",
		"Tobi wasn't my boyfriend, he was my flatmate.",
		"Sorry, I meant my aunt.",
		"No, it was the other job.",
		"That's wrong: I quit in March.",
		"Small correction, I have two kids.",
		"I don’t work at the bakery anymore.",
		"I no longer play football.",
	])("hears a correction in: %s", (words) => {
		expect(soundsLikeCorrection(words)).toBe(true);
	});

	it.each([
		"Work was long today and I'm tired.",
		"My brother came over for dinner.",
		"Christmas is coming and I'm dreading it.",
		"I went for a run and it helped.",
		"Nothing much happened.",
		"I know it's late but I needed to write.",
		"Another Sunday, another weight.",
	])("hears none in: %s", (words) => {
		expect(soundsLikeCorrection(words)).toBe(false);
	});
});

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
