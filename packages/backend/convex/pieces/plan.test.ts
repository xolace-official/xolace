/**
 * Fitting ElevenLabs' composition plan to the length the maker paid for
 * (#997). `music_length_ms` alone came back 20 s short on a 2-minute piece;
 * a plan's section durations are enforced on `music_v2_5`, so the plan must
 * add up to the length exactly. Failure modes: the sections sum to anything
 * else; a section leaves 3–120 s; an instrumental keeps lyric lines (no
 * `force_instrumental` goes with a plan); a plan we can't fit is sent anyway.
 */
import { describe, expect, it } from "vitest";
import { fitPlan } from "./plan";

const chunk = (duration_ms: number, text = "[Verse]") => ({
	duration_ms,
	positive_styles: ["piano"],
	text,
});

const durations = (plan: ReturnType<typeof fitPlan>) =>
	plan?.chunks.map((c) => c.duration_ms);

describe("fitPlan: a plan that adds up to the length paid for", () => {
	it("scales the sections to the length, keeping their shares", () => {
		const plan = fitPlan(
			{ chunks: [chunk(10_000), chunk(20_000), chunk(30_000)] },
			120_000,
			false
		);
		expect(durations(plan)).toEqual([20_000, 40_000, 60_000]);
	});

	it("puts what rounding leaves on the last section", () => {
		const plan = fitPlan(
			{ chunks: [chunk(10_000), chunk(10_000), chunk(10_000)] },
			100_000,
			false
		);
		expect(durations(plan)).toEqual([33_333, 33_333, 33_334]);
	});

	it("keeps every section between 3 and 120 seconds", () => {
		const plan = fitPlan(
			{ chunks: [chunk(3000), chunk(117_000)] },
			60_000,
			false
		);
		expect(durations(plan)).toEqual([3000, 57_000]);
	});

	it("gives up on a length its sections can't reach", () => {
		expect(fitPlan({ chunks: [chunk(60_000)] }, 180_000, false)).toBe(
			undefined
		);
	});

	it("gives up on anything that isn't a plan of text sections", () => {
		expect(fitPlan({ chunks: [] }, 30_000, false)).toBe(undefined);
		expect(fitPlan({ sections: [chunk(30_000)] }, 30_000, false)).toBe(
			undefined
		);
		expect(
			fitPlan({ chunks: [{ range: {}, song_id: "s" }] }, 30_000, false)
		).toBe(undefined);
		expect(fitPlan(null, 30_000, false)).toBe(undefined);
	});

	it("keeps a song's words as planned", () => {
		const plan = fitPlan(
			{ chunks: [chunk(30_000, "[Verse 1]\nRain on glass")] },
			30_000,
			false
		);
		expect(plan?.chunks[0]).toEqual({
			duration_ms: 30_000,
			positive_styles: ["piano"],
			text: "[Verse 1]\nRain on glass",
		});
	});

	it("keeps only an instrumental's section names and rules out vocals", () => {
		const plan = fitPlan(
			{
				chunks: [
					{ ...chunk(10_000, "[Verse 1]\nRain on glass\n{softly}") },
					{ ...chunk(10_000, "slow and warm"), negative_styles: ["drums"] },
					{ ...chunk(10_000, "[Outro]"), negative_styles: ["vocals"] },
				],
			},
			30_000,
			true
		);
		expect(plan?.chunks).toEqual([
			{
				duration_ms: 10_000,
				negative_styles: ["vocals"],
				positive_styles: ["piano"],
				text: "[Verse 1]",
			},
			{
				duration_ms: 10_000,
				negative_styles: ["drums", "vocals"],
				positive_styles: ["piano"],
				text: "[Instrumental]",
			},
			{
				duration_ms: 10_000,
				negative_styles: ["vocals"],
				positive_styles: ["piano"],
				text: "[Outro]",
			},
		]);
	});
});
