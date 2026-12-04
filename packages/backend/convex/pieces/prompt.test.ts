/**
 * The one prompt builder (#1000): Xolace's fixed layers and the maker's
 * words, onto what ElevenLabs is asked for (a plan, then a compose from it,
 * or from the prompt when no plan fits). Failure modes: the maker's words
 * appear twice or leak into a style list; lyrics are reworded or dropped;
 * an instrumental is sung, or a song is forced instrumental; word timestamps
 * aren't asked for a song; the model falls back to ElevenLabs' default;
 * a plan that can't reach the length is sent anyway.
 */
import { describe, expect, it } from "vitest";
import { composeBody, planBody } from "./prompt";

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
