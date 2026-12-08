import { validSections } from "@xolace/backend/convex/pieces/sections";
import { describe, expect, it } from "vitest";
import type { PlanSections } from "../words-model";
import { fromSheet, type SheetPlan, toSheet } from "./sections-model";
import { addStyle, canAddStyle, styleRefusal } from "./style-model";

const PLAN: PlanSections = {
	sections: [
		{ name: "Intro", styles: ["soft pads", "rain"], weight: 1 },
		{ lines: "Slow rain on the glass", name: "Verse", styles: [], weight: 2 },
		{ name: "Outro", styles: [], weight: 1 },
	],
	styles: ["warm", "unhurried"],
};

const sheet = (): SheetPlan => toSheet(PLAN);
const keyOf = (s: SheetPlan, i: number) => s.sections[i]?.key ?? "";

describe("adding a style (#1040)", () => {
	it("takes up to 8 styles on the whole piece and 5 on a part", () => {
		let s = sheet();
		for (const style of ["a", "b", "c", "d", "e", "f"]) {
			expect(canAddStyle(s, null)).toBe(true);
			s = addStyle(s, null, style);
		}
		expect(s.styles).toHaveLength(8);
		expect(canAddStyle(s, null)).toBe(false);
		expect(styleRefusal(s, null, "one more")).toBe("full");
		expect(addStyle(s, null, "one more").styles).toHaveLength(8);

		const k = keyOf(s, 0);
		for (const style of ["a", "b", "c"]) {
			expect(canAddStyle(s, k)).toBe(true);
			s = addStyle(s, k, style);
		}
		expect(s.sections[0]?.styles).toHaveLength(5);
		expect(canAddStyle(s, k)).toBe(false);
		expect(styleRefusal(s, k, "one more")).toBe("full");
		// Another part still has room.
		expect(canAddStyle(s, keyOf(s, 1))).toBe(true);
	});

	it("takes styles in English only", () => {
		expect(styleRefusal(sheet(), null, "80 BPM, G major (slow)")).toBeNull();
		for (const style of ["café jazz", "ピアノ", "тихо", "calm 🌧"]) {
			expect(styleRefusal(sheet(), null, style)).toBe("english");
			expect(addStyle(sheet(), null, style)).toEqual(sheet());
		}
	});

	it("doesn't add a style its list already has, whatever its case", () => {
		expect(styleRefusal(sheet(), null, " WARM ")).toBe("duplicate");
		expect(addStyle(sheet(), null, "Warm")).toEqual(sheet());
		const k = keyOf(sheet(), 0);
		expect(styleRefusal(sheet(), k, "Soft  Pads")).toBe("duplicate");
		// The same style on another list is a different chip.
		expect(styleRefusal(sheet(), k, "warm")).toBeNull();
		expect(styleRefusal(sheet(), null, "rain")).toBeNull();
	});

	it("only builds plans generate takes", () => {
		let s = sheet();
		const tried = [
			"lo-fi",
			"  Slow   build ",
			"rock ‘n’ roll",
			"café jazz",
			"a".repeat(61),
			"WARM",
			"   ",
			"80 BPM",
			"G major",
			"whispered vocals",
			"soft strings",
		];
		for (const style of tried) {
			s = addStyle(s, null, style);
			for (const part of s.sections) {
				s = addStyle(s, part.key, style);
			}
		}
		expect(s.styles).toHaveLength(8);
		expect(validSections(fromSheet(s))).toBe(true);
	});
});
