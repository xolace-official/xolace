import { describe, expect, it } from "vitest";
import {
	afterDraft,
	afterPlanDrafted,
	afterPutBack,
	composedOf,
	NO_PROVENANCE,
} from "./composed-model";
import { NO_WORDS, type PlanSections, type Words } from "./words-model";

const NOTHING_EDITED = {
	editedDescription: false,
	editedLyrics: false,
	editedSections: false,
	lyricsDrafted: false,
	wordsReused: false,
};

const typed = (over: Partial<Words>): Words => ({ ...NO_WORDS, ...over });

const PLAN: PlanSections = {
	sections: [{ name: "Verse", styles: ["warm"], weight: 1 }],
	styles: ["piano"],
};

describe("composedOf: what piece_started may say of the words (#1011)", () => {
	it("says nothing was edited when Xolace put nothing in", () => {
		expect(
			composedOf(NO_PROVENANCE, typed({ description: "rain, piano" }))
		).toEqual(NOTHING_EDITED);
	});

	it("tells a drafted description kept from one the maker changed", () => {
		const p = afterDraft(
			NO_PROVENANCE,
			"description",
			"Soft rain, slow piano "
		);
		expect(
			composedOf(p, typed({ description: "Soft rain, slow piano" }))
				.editedDescription
		).toBe(false);
		expect(
			composedOf(p, typed({ description: "Soft rain, cello" }))
				.editedDescription
		).toBe(true);
	});

	it("marks drafted lyrics, and whether they were changed", () => {
		const p = afterDraft(NO_PROVENANCE, "lyrics", "Morning light");
		const kept = typed({ lyrics: "Morning light", lyricsOn: true });
		expect(composedOf(p, kept)).toEqual({
			...NOTHING_EDITED,
			lyricsDrafted: true,
		});
		expect(
			composedOf(p, { ...kept, lyrics: "Evening light" }).editedLyrics
		).toBe(true);
	});

	it("compares a drafted plan whole", () => {
		const p = afterPlanDrafted(NO_PROVENANCE, PLAN);
		expect(composedOf(p, typed({ sections: PLAN })).editedSections).toBe(false);
		const changed = { ...PLAN, styles: ["guitar"] };
		expect(composedOf(p, typed({ sections: changed })).editedSections).toBe(
			true
		);
	});

	it("marks reused words, measuring every field from them", () => {
		const back = typed({ description: "Rain", lengthS: 120 });
		const p = afterPutBack(back, true);
		expect(composedOf(p, back)).toEqual({
			...NOTHING_EDITED,
			wordsReused: true,
		});
		expect(composedOf(p, { ...back, description: "Rain, softer" })).toEqual({
			...NOTHING_EDITED,
			editedDescription: true,
			wordsReused: true,
		});
	});

	it("doesn't count Make again's words as reused", () => {
		const back = typed({ description: "Rain" });
		expect(composedOf(afterPutBack(back, false), back).wordsReused).toBe(false);
	});

	it("never carries words: only booleans", () => {
		const p = afterDraft(NO_PROVENANCE, "description", "secret words");
		for (const value of Object.values(
			composedOf(p, typed({ description: "other words" }))
		)) {
			expect(typeof value).toBe("boolean");
		}
	});
});
