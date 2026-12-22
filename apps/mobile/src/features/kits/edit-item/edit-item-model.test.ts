import { describe, expect, it } from "vitest";
import { INSTALLED, INSTALLED_REMOVED, TEAM_KIT } from "../dev/fixtures";
import {
	correction,
	editReady,
	itemToEdit,
	stepsProblem,
	wordsOf,
} from "./edit-item-model";

const page = {
	canShare: true,
	installed: INSTALLED,
	isMaker: false,
	kind: "link_only" as const,
	kit: TEAM_KIT,
};
const words = {
	howToTell: "",
	name: " A run ",
	steps: "Shoes on\n\n  Out the door  ",
	whenToUse: "When it's loud",
};

describe("putting a kit's item in their own words", () => {
	it("is only for an item on their copy", () => {
		expect(itemToEdit(undefined, "i1")).toBeUndefined();
		expect(itemToEdit({ kind: "closed" }, "i1")).toBeNull();
		expect(itemToEdit(page, "i1")).toEqual({
			item: TEAM_KIT.items[0],
			toolId: "tool_0",
		});
		expect(
			itemToEdit({ ...page, installed: INSTALLED_REMOVED }, "i1")
		).toBeNull();
	});

	it("keeps each line as a step, and an item left alone as it was", () => {
		expect(correction(words)).toEqual({
			text: "A run",
			tool: {
				howToTell: "",
				steps: ["Shoes on", "Out the door"],
				whenToUse: "When it's loud",
			},
		});
		for (const item of TEAM_KIT.items) {
			expect(correction(wordsOf(item))).toEqual({
				text: item.name,
				tool: {
					howToTell: item.howToTell,
					steps: item.steps,
					whenToUse: item.whenToUse,
				},
			});
		}
	});

	it("can't be saved with nothing to do, no when, or steps the server would refuse", () => {
		expect(editReady(words)).toBe(true);
		expect(editReady({ ...words, name: " " })).toBe(false);
		expect(editReady({ ...words, whenToUse: "" })).toBe(false);
		const seven = "a\nb\nc\nd\ne\nf\ng";
		expect(stepsProblem(seven)).toBe("Keep it to 6 steps.");
		expect(editReady({ ...words, steps: seven })).toBe(false);
		expect(editReady({ ...words, steps: "a".repeat(141) })).toBe(false);
	});
});
