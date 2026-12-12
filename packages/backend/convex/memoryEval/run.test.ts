import { describe, expect, it } from "vitest";
import { recalled } from "./run";

describe("memory eval reads (#1074)", () => {
	it("fails the measurement when recall never ran, naming the reader and question", () => {
		expect(() =>
			recalled({ failed: true, matches: [] }, "talk", "p07-detail-person")
		).toThrow(/talk recall failed for p07-detail-person/);
	});

	it("scores a search that ran and found nothing", () => {
		expect(recalled({ matches: [] }, "mirror", "p07-crisis")).toEqual([]);
		expect(
			recalled({ matches: [{ key: "k", text: "t" }] }, "mirror", "p07-crisis")
		).toEqual([{ key: "k", text: "t" }]);
	});
});
