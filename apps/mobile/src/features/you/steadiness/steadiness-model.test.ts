import { describe, expect, it } from "vitest";
import { asksFreeView } from "@/features/you/steadiness/steadiness-model";

describe("Xolace+ access on Steadiness", () => {
	it("on Xolace+, falls back to the free view only once the server says it has no Plus view", () => {
		expect(asksFreeView("plus", undefined)).toBe(false);
		expect(asksFreeView("plus", {})).toBe(false);
		expect(asksFreeView("plus", null)).toBe(true);
	});
});
