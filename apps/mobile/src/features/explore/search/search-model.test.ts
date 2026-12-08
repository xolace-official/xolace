import { describe, expect, it } from "vitest";
import { sectionOf, showsSeeAll } from "@/features/explore/search/search-model";

describe("search model", () => {
	it("falls back to Lantern for an unknown section", () => {
		expect(sectionOf("music")).toBe("music");
		expect(sectionOf("places")).toBe("places");
		expect(sectionOf("toString")).toBe("lantern");
		expect(sectionOf(undefined)).toBe("lantern");
	});

	it("offers See all only for this query's results past the preview", () => {
		expect(showsSeeAll("calm", true, 6)).toBe(true);
		expect(showsSeeAll("calm", true, 5)).toBe(false);
		expect(showsSeeAll("calm", false, 9)).toBe(false);
		expect(showsSeeAll("", true, 9)).toBe(false);
	});
});
