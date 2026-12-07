import { validSections } from "@xolace/backend/convex/pieces/sections";
import { describe, expect, it } from "vitest";
import { PIECES_COPY as C } from "../copy";
import type { PlanSections } from "../words-model";
import { addPart, fromSheet, type SheetPlan, toSheet } from "./sections-model";
import {
	addStyle,
	addTyped,
	canAddStyle,
	dropStyle,
	styleNotice,
	styleRefusal,
	styleWhy,
	untoldStyles,
} from "./style-model";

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

describe("taking a style off (#1001)", () => {
	it("removes a style from the whole piece, or from one part", () => {
		expect(dropStyle(sheet(), null, "warm").styles).toEqual(["unhurried"]);
		const s = dropStyle(sheet(), keyOf(sheet(), 0), "rain");
		expect(s.sections[0]?.styles).toEqual(["soft pads"]);
		expect(s.styles).toEqual(["warm", "unhurried"]);
	});
});

describe("adding a style (#1040)", () => {
	it("adds a style to the whole piece, after the ones there", () => {
		const s = addStyle(sheet(), null, "piano");
		expect(s.styles).toEqual(["warm", "unhurried", "piano"]);
		expect(fromSheet(s).styles).toEqual(["warm", "unhurried", "piano"]);
	});

	it("adds a style to one part, a part the maker added included", () => {
		const s = addStyle(sheet(), keyOf(sheet(), 1), "whispered vocals");
		expect(s.sections[1]?.styles).toEqual(["whispered vocals"]);
		expect(s.styles).toEqual(["warm", "unhurried"]);
		const own = addStyle(addPart(sheet(), "new"), "new", "soft strings");
		expect(fromSheet(own).sections[3]?.styles).toEqual(["soft strings"]);
	});

	it("doesn't add a blank style, and trims the spaces around one", () => {
		expect(styleRefusal(sheet(), null, "   ")).toBe("blank");
		expect(addStyle(sheet(), null, "   ")).toEqual(sheet());
		expect(addStyle(sheet(), null, "  slow   build ").styles).toEqual([
			"warm",
			"unhurried",
			"slow build",
		]);
	});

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

	it("takes a style of up to 60 characters", () => {
		expect(styleRefusal(sheet(), null, "a".repeat(60))).toBeNull();
		expect(styleRefusal(sheet(), null, "a".repeat(61))).toBe("long");
		expect(addStyle(sheet(), null, "a".repeat(61))).toEqual(sheet());
	});

	it("takes styles in English only", () => {
		expect(styleRefusal(sheet(), null, "80 BPM, G major (slow)")).toBeNull();
		for (const style of ["café jazz", "ピアノ", "тихо", "calm 🌧"]) {
			expect(styleRefusal(sheet(), null, style)).toBe("english");
			expect(addStyle(sheet(), null, style)).toEqual(sheet());
		}
	});

	it("keeps the quotes and dashes a phone's keyboard curls as plain ones", () => {
		const s = addStyle(sheet(), null, "rock ‘n’ roll — “live”");
		expect(s.styles[2]).toBe("rock 'n' roll - \"live\"");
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

	it("reads a drafted style as it would a typed one when looking for it", () => {
		// A draft only loses the spaces around a style, not the ones inside.
		const drafted = toSheet({ ...PLAN, styles: ["soft  pads"] });
		expect(styleRefusal(drafted, null, "SOFT pads")).toBe("duplicate");
		expect(addStyle(drafted, null, "Soft Pads").styles).toEqual(["soft  pads"]);
	});

	it("says why a style wasn't added, where the sheet doesn't already show it", () => {
		expect(styleNotice("long")).toBe(C.sectionsSheet.styleTooLong(60));
		expect(styleNotice("english")).toBe(C.sectionsSheet.styleEnglish);
		expect(styleNotice("duplicate")).toBe(C.sectionsSheet.styleDuplicate);
		// An empty field and a full row speak for themselves.
		expect(styleNotice("blank")).toBeNull();
		expect(styleNotice("full")).toBeNull();
	});

	it("keeps a style still in its field when ✓ is tapped, where it can be added", () => {
		const k = keyOf(sheet(), 1);
		const typed = new Map<string | null, string>([
			[null, " piano "],
			[k, "whispered vocals"],
		]);
		const s = addTyped(sheet(), typed);
		expect(s.styles).toEqual(["warm", "unhurried", "piano"]);
		expect(s.sections[1]?.styles).toEqual(["whispered vocals"]);
		// One that can't be added is left out, as return would have left it.
		const refused = new Map<string | null, string>([[null, "café jazz"]]);
		expect(addTyped(sheet(), refused)).toEqual(sheet());
		expect(addTyped(sheet(), new Map())).toEqual(sheet());
	});

	it("says why before ✓ leaves a typed style out, once", () => {
		const long = "a".repeat(61);
		const k = keyOf(sheet(), 0);
		const typed = new Map<string | null, string>([
			[null, long],
			[k, "Soft Pads"],
			[keyOf(sheet(), 1), "piano"],
			[keyOf(sheet(), 2), "  "],
			// Its part was removed with the field still open.
			["gone", long],
		]);
		const untold = untoldStyles(sheet(), typed, new Map());
		expect([...untold]).toEqual([
			[null, long],
			[k, "Soft Pads"],
		]);
		// Told once, ✓ goes ahead without them.
		expect(untoldStyles(sheet(), typed, untold).size).toBe(0);
		// Typed over since: that's another style to speak of.
		const retyped = new Map(typed).set(null, "café jazz");
		expect([...untoldStyles(sheet(), retyped, untold)]).toEqual([
			[null, "café jazz"],
		]);
	});

	it("shows why under a field only once the maker's been told", () => {
		const long = "a".repeat(61);
		const told = new Map<string | null, string>([[null, long]]);
		expect(styleWhy(sheet(), null, long, told)).toBe(
			C.sectionsSheet.styleTooLong(60)
		);
		// Still typing: nothing interrupts.
		expect(styleWhy(sheet(), null, long, new Map())).toBeNull();
		expect(styleWhy(sheet(), null, `${long}b`, told)).toBeNull();
		// Room was made for it since: nothing to say.
		const dup = new Map<string | null, string>([[null, "Warm"]]);
		expect(styleWhy(sheet(), null, "Warm", dup)).toBe(
			C.sectionsSheet.styleDuplicate
		);
		expect(
			styleWhy(dropStyle(sheet(), null, "warm"), null, "Warm", dup)
		).toBeNull();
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
