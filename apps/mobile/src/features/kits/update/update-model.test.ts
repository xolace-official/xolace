import { describe, expect, it } from "vitest";
import { SUMMARY } from "./dev/fixtures";
import { updateLine } from "./update-model";

describe("what an update says it changes", () => {
	it("counts each kind of change, and leaves out the ones there are none of", () => {
		expect(updateLine(SUMMARY.items)).toBe(
			"2 changed, 1 new, 1 you made your own, 1 the maker dropped, kept for you"
		);
		expect(
			updateLine(SUMMARY.items.filter((row) => row.change === "new"))
		).toBe("1 new");
	});

	it("says so when only the kit's own words are new", () => {
		expect(updateLine([])).toBe(
			"The items are the same. Its name, cover or words changed."
		);
	});
});
