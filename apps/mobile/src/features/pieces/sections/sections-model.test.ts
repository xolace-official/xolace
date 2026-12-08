import { describe, expect, it } from "vitest";
import { PIECES_COPY as C } from "../copy";
import { NO_WORDS, type PlanSections } from "../words-model";
import {
	addPart,
	dropPart,
	fromSheet,
	linesToKeep,
	lyricsChoices,
	lyricsForDraft,
	partTimes,
	rename,
	reweigh,
	type SheetPlan,
	setLines,
	sheetProblem,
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
const names = (s: SheetPlan) => s.sections.map((p) => p.name);
const keyOf = (s: SheetPlan, i: number) => s.sections[i]?.key ?? "";

describe("the Sections sheet's edits (#1001)", () => {
	it("gives back exactly the plan it was opened with when nothing changed", () => {
		expect(fromSheet(sheet())).toEqual(PLAN);
	});

	it("renames a part, and a part left without a name is a Section", () => {
		const s = rename(sheet(), keyOf(sheet(), 1), "First verse");
		expect(names(s)).toEqual(["Intro", "First verse", "Outro"]);
		const blank = rename(sheet(), keyOf(sheet(), 0), "   ");
		expect(fromSheet(blank).sections[0]?.name).toBe(C.sectionsSheet.unnamed);
	});

	it("sets a part's relative length between 1 and 4", () => {
		const k = keyOf(sheet(), 0);
		expect(reweigh(sheet(), k, 3).sections[0]?.weight).toBe(3);
		expect(reweigh(sheet(), k, 5).sections[0]?.weight).toBe(4);
		expect(reweigh(sheet(), k, 0).sections[0]?.weight).toBe(1);
	});

	it("shows each part's time in the length chosen, adding up to it", () => {
		expect(partTimes(sheet(), 60)).toEqual(["0:15", "0:30", "0:15"]);
		expect(partTimes(sheet(), 120)).toEqual(["0:30", "1:00", "0:30"]);
	});

	it("writes a part's lines", () => {
		const s = setLines(sheet(), keyOf(sheet(), 2), "Let it fall");
		expect(fromSheet(s).sections[2]?.lines).toBe("Let it fall");
	});

	it("adds a part at the end, up to eight", () => {
		const s = addPart(sheet(), "new");
		expect(names(s)).toEqual([
			"Intro",
			"Verse",
			"Outro",
			C.sectionsSheet.unnamed,
		]);
		expect(s.sections[3]).toMatchObject({ key: "new", styles: [], weight: 1 });
		let full = sheet();
		for (const k of ["a", "b", "c", "d", "e", "f"]) {
			full = addPart(full, k);
		}
		expect(full.sections).toHaveLength(8);
	});

	it("removes a part, down to one", () => {
		let s = dropPart(sheet(), keyOf(sheet(), 1));
		expect(names(s)).toEqual(["Intro", "Outro"]);
		s = dropPart(s, keyOf(s, 0));
		expect(dropPart(s, keyOf(s, 0)).sections).toHaveLength(1);
	});
});

describe("sheetProblem: what stops ✓ (#1001)", () => {
	it("nothing, for a plan within ElevenLabs' limits", () => {
		expect(sheetProblem(sheet(), true)).toBeNull();
	});

	it("a part with more lines than a part can sing", () => {
		const many = Array.from({ length: 17 }, (_, i) => `line ${i}`).join("\n");
		const s = setLines(sheet(), keyOf(sheet(), 1), many);
		expect(sheetProblem(s, true)).toBe(C.sectionsSheet.tooManyLines("Verse"));
		// An instrumental sends no lines, so they can't stop it.
		expect(sheetProblem(s, false)).toBeNull();
	});

	it("more lyrics in all than a piece can sing", () => {
		let s = sheet();
		const lines = Array.from({ length: 10 }, () => "a".repeat(120)).join("\n");
		for (const p of s.sections) {
			s = setLines(s, p.key, lines);
		}
		expect(sheetProblem(s, true)).toBe(C.sectionsSheet.tooMuch);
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

	it("nothing for a plan without lines, or for an instrumental", () => {
		const bare = setLines(sheet(), keyOf(sheet(), 1), " ");
		expect(linesToKeep(bare, sungWords)).toBeUndefined();
		expect(linesToKeep(sheet(), { ...sungWords, lyricsOn: false })).toBe(
			undefined
		);
	});
});

describe("lyricsChoices: what the sheet's draft buttons offer", () => {
	const sungWords = { ...NO_WORDS, lyrics: "My own line", lyricsOn: true };

	it("one tap for an instrumental, even with lines written", () => {
		expect(lyricsChoices(null, { ...sungWords, lyricsOn: false })).toEqual([]);
		expect(lyricsChoices(sheet(), { ...sungWords, lyricsOn: false })).toEqual(
			[]
		);
	});

	it("one tap with Lyrics on and nothing written", () => {
		expect(lyricsChoices(null, { ...sungWords, lyrics: "  " })).toEqual([]);
		const bare = setLines(sheet(), keyOf(sheet(), 1), " ");
		expect(lyricsChoices(bare, sungWords)).toEqual([]);
	});

	it("keep or new, before a plan, for the composer's lyrics", () => {
		expect(lyricsChoices(null, sungWords)).toEqual(["keep", "new"]);
	});

	it("keep or new, under a plan, for its own lines, whatever the lyrics field holds", () => {
		expect(lyricsChoices(sheet(), { ...sungWords, lyrics: "" })).toEqual([
			"keep",
			"new",
		]);
	});
});

describe("lyricsForDraft: the lyrics a sheet draft sends", () => {
	const sungWords = { ...NO_WORDS, lyrics: "My own line", lyricsOn: true };

	it("the lines to keep, picked or by default", () => {
		expect(lyricsForDraft(null, sungWords)).toBe("My own line");
		expect(lyricsForDraft(null, sungWords, "keep")).toBe("My own line");
		expect(lyricsForDraft(sheet(), sungWords, "keep")).toBe(
			"Slow rain on the glass"
		);
	});

	it("none for new lyrics, so the sung parts get fresh lines", () => {
		expect(lyricsForDraft(null, sungWords, "new")).toBeUndefined();
		expect(lyricsForDraft(sheet(), sungWords, "new")).toBeUndefined();
	});
});
