import { describe, expect, it } from "vitest";
import { lateCareDue } from "./letters-contract";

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
