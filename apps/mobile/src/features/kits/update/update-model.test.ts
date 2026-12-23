import { describe, expect, it } from "vitest";
import { SUMMARY } from "./dev/fixtures";
import {
	changeLine,
	chosenOn,
	type UpdateRow,
	updateLine,
} from "./update-model";

it("drops what they chose once a newer version is offered", () => {
	const choice = { keys: ["k1"], version: 2 };
	expect(chosenOn(choice, 2)).toEqual(["k1"]);
	expect(chosenOn(choice, 3)).toEqual([]);
	expect(chosenOn(null, 2)).toEqual([]);
});

describe("what an update says it changes", () => {
	it("counts each kind of change, and leaves out the ones there are none of", () => {
		expect(updateLine(SUMMARY.items)).toBe(
			"2 changed, 1 new, 1 you made your own, 1 the maker dropped, kept for you"
		);
		expect(
			updateLine(SUMMARY.items.filter((row) => row.change === "new"))
		).toBe("1 new");
	});

	it("says what an item they edited takes all the same", () => {
		const edited = SUMMARY.items.find((row) => row.change === "edited");
		const line = (more: Partial<UpdateRow>) =>
			changeLine({ ...(edited as UpdateRow), ...more });
		expect(line({ takes: undefined })).toBe(
			"You changed this one, so yours stays. The maker's now says:"
		);
		expect(line({ takes: "new" })).toBe(
			"Keeps your words, takes the maker's new action: Reach out: a friend on your course. The maker's now says:"
		);
		expect(line({ takes: "no_timer" })).toBe(
			"Keeps your words, but the maker took out its timer. The maker's now says:"
		);
	});

	it("says so when only the kit's own words are new", () => {
		expect(updateLine([])).toBe(
			"The items are the same. Its name, cover or words changed."
		);
	});
});
