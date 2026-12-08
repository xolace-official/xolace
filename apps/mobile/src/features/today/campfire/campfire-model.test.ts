import { describe, expect, it } from "vitest";
import { campfireLine, campfireView } from "./campfire-model";

describe("campfireView", () => {
	it("falls back to the v2 intake's count when the cohort is hidden", () => {
		const stats = { campers: 1200, lighterPercent: 62 };
		expect(campfireView({ status: "hidden" }, stats, true)).toEqual({
			count: 1200,
			kind: "stats",
			lighterPercent: 62,
		});
		expect(campfireView({ status: "hidden" }, stats, false)).toBeNull();
		expect(campfireView({ status: "hidden" }, null, true)).toBeNull();
	});
});

describe("campfireLine", () => {
	it("says others, with no number, while warming", () => {
		expect(
			campfireLine({ emotion: "anxiety", kind: "warming" }).count
		).toBeNull();
	});
});
