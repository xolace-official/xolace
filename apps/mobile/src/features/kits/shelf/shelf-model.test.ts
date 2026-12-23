import { describe, expect, it } from "vitest";
import { EMPTY_SHELF, SHELF } from "../dev/fixtures-shelf";
import { shelfState, shownNeed } from "./shelf-model";

// What can go wrong (#1237): a need the team hid keeps its chip on, with its
// kits; an empty rail shows its title alone; one need's kits read as loaded.

describe("shownNeed", () => {
	it("is the picked chip while the shelf still has that need, else All", () => {
		expect(shownNeed(SHELF, "exams")).toBe("exams");
		expect(shownNeed(SHELF, "hidden-since")).toBeNull();
		expect(shownNeed(undefined, "exams")).toBeNull();
	});
});

describe("shelfState", () => {
	const ready = (...args: Parameters<typeof shelfState>) => {
		const state = shelfState(...args);
		if (state.phase !== "ready") {
			throw new Error(state.phase);
		}
		return state;
	};

	it("puts the season first, by the team's title, and leaves empty rails out", () => {
		const { rails } = ready({ ...SHELF, fromStudents: [] }, null, undefined);
		expect(rails.map(({ title, why }) => [title, why])).toEqual([
			["Kits for exam season", "Picked by the Xolace team"],
			["From Xolacers and partners", undefined],
			["New on the shelf", undefined],
		]);
		expect(rails[0]?.kits).toBe(SHELF.season?.kits);
		expect(ready(EMPTY_SHELF, null, undefined).rails).toEqual([]);
	});

	it("tells a need still loading from one with no kits", () => {
		expect(ready(SHELF, "exams", undefined).needKits).toBeUndefined();
		expect(ready(SHELF, "exams", null).needKits).toEqual([]);
	});

	it("is closed when kits are switched off", () => {
		expect(shelfState(null, null, undefined)).toEqual({ phase: "closed" });
	});
});
