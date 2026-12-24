import { describe, expect, it } from "vitest";
import { NO_WORDS, type PlanSections } from "../words-model";
import {
	fromSheet,
	linesToKeep,
	type SheetPlan,
	setLines,
	toSheet,
} from "./sections-model";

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

describe("the Sections sheet's edits (#1001)", () => {
	it("gives back exactly the plan it was opened with when nothing changed", () => {
		expect(fromSheet(sheet())).toEqual(PLAN);
	});
});

describe("linesToKeep: the lines a draft lays in (#1001)", () => {
	const sungWords = { ...NO_WORDS, lyrics: " My own line ", lyricsOn: true };

	it("once there's a plan, the sheet's own lines, edits and all, not the lyrics field", () => {
		const edited = setLines(sheet(), keyOf(sheet(), 2), "Still here");
		expect(linesToKeep(edited, sungWords)).toBe(
			"Slow rain on the glass\n\nStill here"
		);
	});
});
