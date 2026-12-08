import { describe, expect, it } from "vitest";
import {
	lyricsToSend,
	makeAgain,
	type PlanSections,
	refusedCard,
	reuseWords,
	sectionsToSend,
	toggleLyrics,
	type Words,
} from "./words-model";

/** An empty composer: an instrumental, the 1 min default. */
const EMPTY: Words = {
	description: "",
	lengthS: 60,
	lyrics: "",
	lyricsOn: false,
	sections: null,
};

describe("reuseWords: 'Use these words' on a failed card (#998)", () => {
	const failed = { description: "soft rain, slow piano", lengthS: 120 };

	it("asks before replacing words the maker is writing", () => {
		expect(
			reuseWords({ ...EMPTY, description: "a brass band at dawn" }, failed)
		).toEqual({
			ask: true,
			words: {
				description: "soft rain, slow piano",
				lengthS: 120,
				lyrics: "",
				lyricsOn: false,
				sections: null,
			},
		});
	});

	it("asks before replacing lyrics the maker is writing (#1000)", () => {
		const writing = {
			...EMPTY,
			description: "soft rain, slow piano",
			lyrics: "My own first line",
			lyricsOn: true,
		};
		expect(reuseWords(writing, failed).ask).toBe(true);
		expect(
			reuseWords(writing, { ...failed, lyrics: "My own first line" }).ask
		).toBe(false);
		// Lyrics switched off aren't being written.
		expect(reuseWords({ ...writing, lyricsOn: false }, failed).ask).toBe(false);
	});
});

describe("refusedCard: what a card ElevenLabs turned away offers (#999)", () => {
	const words = { description: "in the style of a famous band", lengthS: 120 };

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

describe("toggleLyrics: the Lyrics chip (#1000)", () => {
	it("keeps the lyrics written while switched off, for switching back on", () => {
		const writing = { ...EMPTY, lyrics: "My own first line", lyricsOn: true };
		const off = toggleLyrics(writing, false, true);
		expect(off.lyrics).toBe("My own first line");
		expect(toggleLyrics(off, true, true)).toEqual(writing);
	});
});

describe("lyricsToSend: what generate sends (#1000)", () => {
	it("sends the lyrics, trimmed, only with Lyrics on", () => {
		expect(
			lyricsToSend({ ...EMPTY, lyrics: "  a line \n", lyricsOn: true })
		).toBe("a line");
		expect(lyricsToSend({ ...EMPTY, lyrics: "a line" })).toBeUndefined();
		expect(lyricsToSend({ ...EMPTY, lyrics: " ", lyricsOn: true })).toBe(
			undefined
		);
	});
});

/** A plan as the Sections sheet keeps it (#1001). */
const PLAN: PlanSections = {
	sections: [
		{ name: "Intro", styles: ["soft pads"], weight: 1 },
		{
			lines: "  Slow rain on the glass  \nI let it fall  ",
			name: "Verse",
			styles: [],
			weight: 2,
		},
		{ lines: "  ", name: "Outro", styles: [], weight: 1 },
	],
	styles: ["warm", "unhurried"],
};

describe("sectionsToSend: what generate sends with a plan (#1001)", () => {
	it("with Lyrics on, the plan with each part's lines trimmed, and blank lines left off", () => {
		expect(
			sectionsToSend({ ...EMPTY, lyricsOn: true, sections: PLAN })
		).toEqual({
			sections: [
				{ name: "Intro", styles: ["soft pads"], weight: 1 },
				{
					lines: "Slow rain on the glass\nI let it fall",
					name: "Verse",
					styles: [],
					weight: 2,
				},
				{ name: "Outro", styles: [], weight: 1 },
			],
			styles: ["warm", "unhurried"],
		});
	});
});

describe("reuseWords puts a piece's plan back (#1001)", () => {
	const card = {
		description: "rain on the glass",
		lengthS: 60,
		lyrics: "Slow rain on the glass",
		sections: PLAN,
	};

	it("asks before replacing a plan the maker shaped", () => {
		const shaped = {
			...EMPTY,
			sections: { ...PLAN, styles: ["bright"] },
		};
		expect(reuseWords(shaped, card).ask).toBe(true);
		expect(reuseWords({ ...EMPTY, sections: PLAN }, card).ask).toBe(false);
	});
});

describe("makeAgain: Make again from a ready piece (#1007)", () => {
	/** A ready piece as its card carries it: what was asked, and what came back. */
	const ready = {
		_id: "piece_1",
		description: "soft rain, slow piano",
		instrumental: false,
		lengthS: 120,
		lyrics: "Rain on the glass",
		peaks: [0.2, 0.8],
		price: 200,
		sections: {
			sections: [
				{ name: "Intro", styles: ["piano"], weight: 1 },
				{ lines: "Rain on the glass", name: "Verse", styles: [], weight: 2 },
			],
			styles: ["warm"],
		},
		title: "Morning Glass",
	};

	it("asks 'Replace what you're writing?' only when the composer holds other words", () => {
		const writing = { ...EMPTY, description: "a brass band at dawn" };
		expect(makeAgain(writing, ready).ask).toBe(true);
		const same = makeAgain(EMPTY, ready).words;
		expect(makeAgain(same, ready).ask).toBe(false);
	});
});
