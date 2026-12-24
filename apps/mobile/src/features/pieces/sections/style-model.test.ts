import { validSections } from "@xolace/backend/convex/pieces/sections";
import { describe, expect, it } from "vitest";
import type { PlanSections } from "../words-model";
import { fromSheet, type SheetPlan, toSheet } from "./sections-model";
import { addStyle } from "./style-model";

const PLAN: PlanSections = {
	sections: [
		{ name: "Intro", styles: ["soft pads", "rain"], weight: 1 },
		{ lines: "Slow rain on the glass", name: "Verse", styles: [], weight: 2 },
		{ name: "Outro", styles: [], weight: 1 },
	],
	styles: ["warm", "unhurried"],
};

const sheet = (): SheetPlan => toSheet(PLAN);

describe("adding a style (#1040)", () => {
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
