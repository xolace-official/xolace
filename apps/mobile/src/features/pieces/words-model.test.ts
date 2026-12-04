import { describe, expect, it } from "vitest";
import { PIECES_COPY as C } from "./copy";
import {
	draftTarget,
	lyricsToSend,
	makeAgain,
	type PlanSections,
	refusedCard,
	reuseWords,
	sectionsToSend,
	sungWords,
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

describe("C.released: what a failed card says came back (#998)", () => {
	it("names the credits given back", () => {
		expect(C.released(200)).toBe("Your 200 credits are back");
		expect(C.released(1200)).toBe("Your 1,200 credits are back");
	});
});

describe("reuseWords: 'Use these words' on a failed card (#998)", () => {
	const failed = { description: "soft rain, slow piano", lengthS: 120 };

	it("puts the words and length back exactly into an empty composer", () => {
		expect(reuseWords(EMPTY, failed)).toEqual({
			ask: false,
			words: {
				description: "soft rain, slow piano",
				lengthS: 120,
				lyrics: "",
				lyricsOn: false,
				sections: null,
			},
		});
		expect(reuseWords({ ...EMPTY, description: "  \n" }, failed).ask).toBe(
			false
		);
	});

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

	it("doesn't ask when the composer already holds the same words", () => {
		expect(
			reuseWords(
				{ ...EMPTY, description: "soft rain, slow piano", lengthS: 30 },
				failed
			).ask
		).toBe(false);
	});

	it("puts a sung piece's lyrics back, with Lyrics on (#1000)", () => {
		expect(
			reuseWords(EMPTY, { ...failed, lyrics: "Light comes in before I do" })
				.words
		).toEqual({
			description: "soft rain, slow piano",
			lengthS: 120,
			lyrics: "Light comes in before I do",
			lyricsOn: true,
			sections: null,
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

describe("toggleLyrics: the Lyrics chip (#1000)", () => {
	it("follows the switch with the length until the maker picks one: 1 min, 2 min with lyrics", () => {
		const on = toggleLyrics(EMPTY, true, false);
		expect(on).toEqual({ ...EMPTY, lengthS: 120, lyricsOn: true });
		expect(toggleLyrics(on, false, false)).toEqual(EMPTY);
	});

	it("keeps a length the maker picked", () => {
		expect(toggleLyrics({ ...EMPTY, lengthS: 180 }, true, true).lengthS).toBe(
			180
		);
		expect(
			toggleLyrics({ ...EMPTY, lengthS: 30, lyricsOn: true }, false, true)
				.lengthS
		).toBe(30);
	});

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

describe("draftTarget: what Draft for me drafts (#1000)", () => {
	it("lyrics, with Lyrics on and a description to draft from", () => {
		expect(draftTarget({ ...EMPTY, description: "rain", lyricsOn: true })).toBe(
			"lyrics"
		);
	});

	it("the description otherwise", () => {
		expect(draftTarget(EMPTY)).toBe("description");
		expect(draftTarget({ ...EMPTY, description: "rain" })).toBe("description");
		expect(draftTarget({ ...EMPTY, description: "  ", lyricsOn: true })).toBe(
			"description"
		);
	});
});

describe("refusedCard keeps a sung piece's lyrics (#1000)", () => {
	it("in both Use this and Edit mine", () => {
		const { choices } = refusedCard({
			description: "like a famous band",
			lengthS: 120,
			lyrics: "Light comes in",
			refusal: { kind: "names", suggestion: "warm indie rock" },
		});
		expect(choices.map((c) => c.words.lyrics)).toEqual([
			"Light comes in",
			"Light comes in",
		]);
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
	it("sends nothing without a plan", () => {
		expect(sectionsToSend(EMPTY)).toBeUndefined();
	});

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

	it("with Lyrics off, the plan without any lines: an instrumental", () => {
		const sent = sectionsToSend({ ...EMPTY, sections: PLAN });
		expect(sent?.sections.map((s) => s.lines)).toEqual([
			undefined,
			undefined,
			undefined,
		]);
		expect(sent?.styles).toEqual(["warm", "unhurried"]);
	});
});

describe("sungWords: what the piece will sing (#1001)", () => {
	it("the plan's lines with a plan, the lyrics field without one, nothing with Lyrics off", () => {
		expect(
			sungWords({ ...EMPTY, lyrics: "mine", lyricsOn: true, sections: PLAN })
		).toBe("Slow rain on the glass\nI let it fall");
		expect(sungWords({ ...EMPTY, lyrics: " mine ", lyricsOn: true })).toBe(
			"mine"
		);
		expect(sungWords({ ...EMPTY, lyrics: "mine", sections: PLAN })).toBe("");
	});
});

describe("Draft for me with a plan (#1001)", () => {
	it("drafts the description: the lyrics are in the sections", () => {
		expect(
			draftTarget({
				...EMPTY,
				description: "rain",
				lyricsOn: true,
				sections: PLAN,
			})
		).toBe("description");
	});
});

describe("reuseWords puts a piece's plan back (#1001)", () => {
	const card = {
		description: "rain on the glass",
		lengthS: 60,
		lyrics: "Slow rain on the glass",
		sections: PLAN,
	};

	it("restores the sections with the words, Lyrics on for a sung plan", () => {
		expect(reuseWords(EMPTY, card).words).toEqual({
			description: "rain on the glass",
			lengthS: 60,
			lyrics: "Slow rain on the glass",
			lyricsOn: true,
			sections: PLAN,
		});
	});

	it("restores an instrumental plan with Lyrics off", () => {
		const { lyrics: _, ...instrumental } = card;
		expect(reuseWords(EMPTY, instrumental).words).toMatchObject({
			lyricsOn: false,
			sections: PLAN,
		});
	});

	it("asks before replacing a plan the maker shaped", () => {
		const shaped = {
			...EMPTY,
			sections: { ...PLAN, styles: ["bright"] },
		};
		expect(reuseWords(shaped, card).ask).toBe(true);
		expect(reuseWords({ ...EMPTY, sections: PLAN }, card).ask).toBe(false);
	});

	it("a card without a plan clears the one in the composer", () => {
		expect(
			reuseWords(
				{ ...EMPTY, sections: PLAN },
				{ description: "x", lengthS: 60 }
			).words.sections
		).toBeNull();
	});

	it("refused cards keep the plan in both choices", () => {
		const { choices } = refusedCard({
			...card,
			refusal: { kind: "names", suggestion: "rain" },
		});
		expect(choices.map((c) => c.words.sections)).toEqual([PLAN, PLAN]);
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

	it("puts back what the maker asked for, and names the piece it's made from", () => {
		expect(makeAgain(EMPTY, ready)).toEqual({
			ask: false,
			madeFrom: "piece_1",
			words: {
				description: "soft rain, slow piano",
				lengthS: 120,
				lyrics: "Rain on the glass",
				lyricsOn: true,
				sections: ready.sections,
			},
		});
	});

	it("an instrumental comes back with Lyrics off", () => {
		const { lyrics: _, sections: __, ...sung } = ready;
		const instrumental = { ...sung, instrumental: true, lengthS: 60 };
		expect(makeAgain(EMPTY, instrumental).words).toEqual({
			description: "soft rain, slow piano",
			lengthS: 60,
			lyrics: "",
			lyricsOn: false,
			sections: null,
		});
	});

	it("asks 'Replace what you're writing?' only when the composer holds other words", () => {
		const writing = { ...EMPTY, description: "a brass band at dawn" };
		expect(makeAgain(writing, ready).ask).toBe(true);
		const same = makeAgain(EMPTY, ready).words;
		expect(makeAgain(same, ready).ask).toBe(false);
	});
});
