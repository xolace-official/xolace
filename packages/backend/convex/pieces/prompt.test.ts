/**
 * The one prompt builder (#1000): Xolace's fixed layers and the maker's
 * words, onto what ElevenLabs is asked for (a plan, then a compose from it,
 * or from the prompt when no plan fits). Failure modes: the maker's words
 * appear twice or leak into a style list; lyrics are reworded or dropped;
 * an instrumental is sung, or a song is forced instrumental; word timestamps
 * aren't asked for a song; the model falls back to ElevenLabs' default;
 * a plan that can't reach the length is sent anyway; a refused card's
 * suggestion carries Xolace's layer or the lyrics into the description, or
 * runs past what the composer takes.
 */
import { describe, expect, it } from "vitest";
import { PIECE_DESCRIPTION_MAX_CHARS } from "../lib/shared";
import { composeBody, planBody, suggestedDescription } from "./prompt";

const DESCRIPTION = "A slow cello under city rain, with space to breathe";
const LYRICS =
	"Streetlights hum a quiet tune\nI walk home slow beneath the moon";

const occurrences = (haystack: string, needle: string) =>
	haystack.split(needle).length - 1;

const chunk = (text: string, duration_ms = 30_000) => ({
	duration_ms,
	negative_styles: ["harsh"],
	positive_styles: ["cello", "ambient"],
	text,
});

describe("planBody: what ElevenLabs plans from", () => {
	it("holds the description once, says instrumental, and always names the model", () => {
		const body = planBody({ description: DESCRIPTION, lengthS: 60 });
		expect(body.model_id).toBe("music_v2_5");
		expect(body.music_length_ms).toBe(60_000);
		expect(occurrences(body.prompt, DESCRIPTION)).toBe(1);
		expect(body.prompt).toMatch(/instrumental/i);
	});

	it("carries the maker's lyrics exactly as written, once, after the description", () => {
		const body = planBody({
			description: DESCRIPTION,
			lengthS: 120,
			lyrics: LYRICS,
		});
		expect(occurrences(body.prompt, LYRICS)).toBe(1);
		expect(occurrences(body.prompt, DESCRIPTION)).toBe(1);
		expect(body.prompt.indexOf(DESCRIPTION)).toBeLessThan(
			body.prompt.indexOf(LYRICS)
		);
		expect(body.prompt).not.toMatch(/instrumental/i);
	});
});

describe("composeBody: what ElevenLabs composes from", () => {
	it("composes an instrumental from the prompt when there's no plan", () => {
		const body = composeBody({ description: DESCRIPTION, lengthS: 30 });
		expect(body).toMatchObject({
			force_instrumental: true,
			model_id: "music_v2_5",
			music_length_ms: 30_000,
			with_timestamps: false,
		});
		expect(body.prompt).toBe(
			planBody({ description: DESCRIPTION, lengthS: 30 }).prompt
		);
		expect(body).not.toHaveProperty("composition_plan");
	});

	it("asks for word timestamps and never forces a song instrumental", () => {
		const body = composeBody({
			description: DESCRIPTION,
			lengthS: 120,
			lyrics: LYRICS,
		});
		expect(body).toMatchObject({
			force_instrumental: false,
			with_timestamps: true,
		});
		expect(occurrences(body.prompt ?? "", LYRICS)).toBe(1);
	});

	it("composes a song from ElevenLabs' plan, fitted, with its sung lines kept", () => {
		const body = composeBody(
			{ description: DESCRIPTION, lengthS: 120, lyrics: LYRICS },
			{ chunks: [chunk("[Verse]\nStreetlights hum"), chunk("[Chorus]\nSlow")] }
		);
		expect(body.composition_plan?.chunks).toEqual([
			{ ...chunk("[Verse]\nStreetlights hum"), duration_ms: 60_000 },
			{ ...chunk("[Chorus]\nSlow"), duration_ms: 60_000 },
		]);
		// A plan goes alone: no prompt, length or force_instrumental beside it.
		expect(body).not.toHaveProperty("prompt");
		expect(body).not.toHaveProperty("music_length_ms");
		expect(body).not.toHaveProperty("force_instrumental");
		expect(body.with_timestamps).toBe(true);
	});

	it("takes an instrumental plan's words out and adds Xolace's no-vocals style", () => {
		const body = composeBody(
			{ description: DESCRIPTION, lengthS: 60 },
			{ chunks: [chunk("[Intro]\nla la"), chunk("hum")] }
		);
		const chunks = body.composition_plan?.chunks ?? [];
		expect(chunks.map((c) => c.text)).toEqual(["[Intro]", "[Instrumental]"]);
		expect(chunks.every((c) => c.negative_styles?.includes("vocals"))).toBe(
			true
		);
	});

	it("never copies the description into a plan: it went in the prompt", () => {
		const body = composeBody(
			{ description: DESCRIPTION, lengthS: 120, lyrics: LYRICS },
			{ chunks: [chunk("[Verse]"), chunk("[Chorus]")] }
		);
		const plan = JSON.stringify(body.composition_plan);
		expect(plan).not.toContain(DESCRIPTION);
		expect(plan).not.toContain("city rain");
	});

	it("falls back to the prompt when the plan can't reach the length", () => {
		const body = composeBody(
			{ description: DESCRIPTION, lengthS: 180 },
			{ chunks: [chunk("[Verse]", 30_000)] }
		);
		expect(body).not.toHaveProperty("composition_plan");
		expect(body.music_length_ms).toBe(180_000);
	});
});

const SECTIONS = {
	sections: [
		{ name: "Intro", styles: ["soft piano"], weight: 1 },
		{
			lines: "Streetlights hum a quiet tune\nI walk home slow",
			name: "Verse",
			styles: ["close vocal"],
			weight: 2,
		},
		{
			lines: "Beneath the moon",
			name: "Chorus",
			styles: ["strings swell"],
			weight: 2,
		},
		{ name: "Outro", styles: ["fade"], weight: 1 },
	],
	styles: ["warm", "unhurried", "acoustic"],
};

describe("composeBody: a maker's section plan (#1001)", () => {
	it("composes the maker's parts in order, fitted to the length paid for, without asking ElevenLabs to plan", () => {
		const body = composeBody({
			description: DESCRIPTION,
			lengthS: 60,
			sections: SECTIONS,
		});
		const chunks = body.composition_plan?.chunks ?? [];
		expect(chunks.map((c) => c.text)).toEqual([
			"[Intro]",
			"[Verse]\nStreetlights hum a quiet tune\nI walk home slow",
			"[Chorus]\nBeneath the moon",
			"[Outro]",
		]);
		// Shares 1:2:2:1 of a minute.
		expect(chunks.map((c) => c.duration_ms)).toEqual([
			10_000, 20_000, 20_000, 10_000,
		]);
		expect(body).not.toHaveProperty("prompt");
		expect(body).not.toHaveProperty("force_instrumental");
		expect(body.model_id).toBe("music_v2_5");
		expect(body.with_timestamps).toBe(true);
	});

	it("carries the whole piece's styles on every part, first, once each", () => {
		const body = composeBody({
			description: DESCRIPTION,
			lengthS: 60,
			sections: {
				...SECTIONS,
				sections: [
					{ name: "Verse", styles: ["warm", "close vocal"], weight: 1 },
					{ name: "Chorus", styles: ["strings swell"], weight: 1 },
				],
			},
		});
		expect(body.composition_plan?.chunks.map((c) => c.positive_styles)).toEqual(
			[
				["warm", "unhurried", "acoustic", "close vocal"],
				["warm", "unhurried", "acoustic", "strings swell"],
			]
		);
	});

	it("keeps a song's wordless parts free of vocals, so ElevenLabs sings only the maker's lines", () => {
		const body = composeBody({
			description: DESCRIPTION,
			lengthS: 60,
			sections: SECTIONS,
		});
		const chunks = body.composition_plan?.chunks ?? [];
		expect(chunks.map((c) => c.negative_styles?.includes("vocals"))).toEqual([
			true,
			false,
			false,
			true,
		]);
	});

	it("makes a plan with no lines an instrumental: labels only, no vocals, no timestamps", () => {
		const body = composeBody({
			description: DESCRIPTION,
			lengthS: 30,
			sections: {
				...SECTIONS,
				sections: SECTIONS.sections.map(({ lines: _, ...s }) => s),
			},
		});
		const chunks = body.composition_plan?.chunks ?? [];
		expect(chunks.map((c) => c.text)).toEqual([
			"[Intro]",
			"[Verse]",
			"[Chorus]",
			"[Outro]",
		]);
		expect(chunks.every((c) => c.negative_styles?.includes("vocals"))).toBe(
			true
		);
		expect(body.with_timestamps).toBe(false);
	});

	it("sings the plan's lines, not lyrics sent beside it, and never sends the description", () => {
		const body = composeBody({
			description: DESCRIPTION,
			lengthS: 60,
			lyrics: "Other words entirely",
			sections: SECTIONS,
		});
		const sent = JSON.stringify(body);
		expect(sent).not.toContain("Other words entirely");
		expect(sent).not.toContain(DESCRIPTION);
	});

	it("keeps every part of eight within ElevenLabs' 3 s floor on a 30 s piece", () => {
		const body = composeBody({
			description: DESCRIPTION,
			lengthS: 30,
			sections: {
				sections: Array.from({ length: 8 }, (_, i) => ({
					name: `Part ${i}`,
					styles: [],
					weight: i === 0 ? 4 : 1,
				})),
				styles: ["calm"],
			},
		});
		const ms = body.composition_plan?.chunks.map((c) => c.duration_ms) ?? [];
		expect(ms.reduce((a, b) => a + b, 0)).toBe(30_000);
		expect(Math.min(...ms)).toBeGreaterThanOrEqual(3000);
	});

	it("makes a part longer than ElevenLabs' 120 s in several chunks, keeping its name, styles and lines", () => {
		const body = composeBody({
			description: DESCRIPTION,
			lengthS: 180,
			sections: {
				sections: [
					{
						lines: "One\nTwo\nThree",
						name: "Whole",
						styles: ["slow"],
						weight: 1,
					},
				],
				styles: ["warm"],
			},
		});
		const chunks = body.composition_plan?.chunks ?? [];
		expect(body).not.toHaveProperty("prompt");
		expect(chunks.map((c) => c.text)).toEqual([
			"[Whole]\nOne\nTwo",
			"[Whole]\nThree",
		]);
		expect(chunks.map((c) => c.duration_ms)).toEqual([90_000, 90_000]);
		expect(chunks.every((c) => c.positive_styles.join() === "warm,slow")).toBe(
			true
		);
	});

	it("splits only the part that is too long, in its share of the length", () => {
		const body = composeBody({
			description: DESCRIPTION,
			lengthS: 180,
			sections: {
				sections: [
					{ name: "Intro", styles: [], weight: 1 },
					{ name: "Drift", styles: [], weight: 4 },
				],
				styles: [],
			},
		});
		const chunks = body.composition_plan?.chunks ?? [];
		expect(chunks.map((c) => c.text)).toEqual([
			"[Intro]",
			"[Drift]",
			"[Drift]",
		]);
		expect(chunks.map((c) => c.duration_ms)).toEqual([36_000, 72_000, 72_000]);
	});

	it("keeps a renamed part's label one label, whatever the name holds", () => {
		const body = composeBody({
			description: DESCRIPTION,
			lengthS: 30,
			sections: {
				sections: [{ name: "Big ]\n[Drop", styles: [], weight: 1 }],
				styles: [],
			},
		});
		expect(body.composition_plan?.chunks[0].text).toBe("[Big Drop]");
	});
});

describe("suggestedDescription: a rewritten prompt, as a description (#999)", () => {
	const REWRITE = "A slow cello under rain, in the style of a quiet film score";
	const sung = { description: DESCRIPTION, lengthS: 120, lyrics: LYRICS };
	const wordless = { description: DESCRIPTION, lengthS: 60 };

	it("keeps a rewrite of the description alone as it came", () => {
		expect(suggestedDescription(`  ${REWRITE}  `, wordless)).toBe(REWRITE);
		expect(suggestedDescription(REWRITE, sung)).toBe(REWRITE);
	});

	it("takes Xolace's instrumental layer back out", () => {
		const prompt = planBody({ ...wordless, description: REWRITE }).prompt;
		expect(suggestedDescription(prompt, wordless)).toBe(REWRITE);
	});

	it("takes the lyrics layer and the lyrics back out of a song's rewrite", () => {
		const prompt = planBody({ ...sung, description: REWRITE }).prompt;
		expect(suggestedDescription(prompt, sung)).toBe(REWRITE);
	});

	it("gives none when the maker's lyrics are in it with no layer to cut at", () => {
		expect(
			suggestedDescription(`${REWRITE}. Lyrics:\n${LYRICS}`, sung)
		).toBeUndefined();
	});

	it("gives none when a section plan's lines are in it", () => {
		expect(
			suggestedDescription(`${REWRITE}\nStreetlights hum a quiet tune`, {
				description: DESCRIPTION,
				lengthS: 60,
				sections: {
					sections: [
						{
							lines: "Streetlights hum a quiet tune",
							name: "Verse",
							styles: [],
							weight: 1,
						},
					],
					styles: [],
				},
			})
		).toBeUndefined();
	});

	it("keeps a rewrite whose words only hold a short lyric inside them", () => {
		const relaxing = "A relaxing piano instrumental";
		const la = { ...sung, lyrics: "la" };
		expect(suggestedDescription(relaxing, la)).toBe(relaxing);
		expect(
			suggestedDescription("A piano piece, singing la la la", la)
		).toBeUndefined();
		expect(suggestedDescription(`${relaxing}: la.`, la)).toBeUndefined();
	});

	it("gives none past the composer's limit, and none when nothing is left", () => {
		const long = "a".repeat(PIECE_DESCRIPTION_MAX_CHARS + 1);
		expect(suggestedDescription(long, wordless)).toBeUndefined();
		expect(suggestedDescription(long.slice(1), wordless)).toBe(long.slice(1));
		const layerOnly = planBody({ ...wordless, description: "" }).prompt;
		expect(suggestedDescription(layerOnly, wordless)).toBeUndefined();
	});
});
