import { ConvexError } from "convex/values";
import { describe, expect, it } from "vitest";
import { isAgeRefusal, lateCareDue } from "./letters-contract";

describe("errors", () => {
	it("knows an age refusal from the server", () => {
		expect(isAgeRefusal(new ConvexError({ code: "age_required" }))).toBe(true);
		expect(
			isAgeRefusal(new ConvexError({ code: "age_restricted", status: "13_17" }))
		).toBe(true);
		expect(isAgeRefusal(new ConvexError({ code: "rate_limited" }))).toBe(false);
		expect(isAgeRefusal(new Error("offline"))).toBe(false);
	});
});

describe("lateCareDue", () => {
	const OPEN = {
		armed: true,
		covered: false,
		risk: "crisis",
		showing: null,
	} as const;

	it("shows a late risk when the app opens", () => {
		expect(lateCareDue({ ...OPEN, risk: "elevated" })).toBe("elevated");
		expect(lateCareDue(OPEN)).toBe("crisis");
	});
});
