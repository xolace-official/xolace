import { describe, expect, it } from "vitest";
import { composeBody } from "./prompt";

const DESCRIPTION = "A slow cello under city rain, with space to breathe";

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
		expect(chunks.map((c) => c.duration_ms)).toEqual([
			10_000, 20_000, 20_000, 10_000,
		]);
		expect(body).not.toHaveProperty("prompt");
		expect(body).not.toHaveProperty("force_instrumental");
		expect(body.model_id).toBe("music_v2_5");
		expect(body.with_timestamps).toBe(true);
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
});
