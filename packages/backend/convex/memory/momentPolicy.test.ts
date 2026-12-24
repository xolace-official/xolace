import { describe, expect, it } from "vitest";
import { momentOf } from "./momentPolicy";

describe("when an anticipated moment comes round", () => {
	it.each([
		[{ every: "week", on: 0 }, true],
		[{ every: "week", on: 6, part: "night" }, true],
		[{ every: "week", on: 7 }, false],
		[{ every: "month", on: 31 }, true],
		[{ every: "month", on: 0 }, false],
		[{ every: "year", on: 5 }, true],
		[{ every: "year", on: 13 }, false],
		[{ every: "week", on: 1.5 }, false],
		[{ every: "day", on: 1 }, false],
		[{ every: "week", on: 0, part: "dawn" }, false],
		[{ date: "2026-03-03" }, false],
	])("%j is a moment: %s", (value, valid) => {
		expect(momentOf(value) !== null).toBe(valid);
	});
});
