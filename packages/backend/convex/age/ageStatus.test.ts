import { describe, expect, it } from "vitest";
import { ageStatusOn, isDateOfBirth } from "./ageStatus";

describe("ageStatusOn", () => {
	it("is adult from the 18th birthday, not the day before", () => {
		expect(ageStatusOn("2008-06-15", "2026-06-14")).toBe("13_17");
		expect(ageStatusOn("2008-06-15", "2026-06-15")).toBe("adult");
		expect(ageStatusOn("2008-06-15", "2026-06-16")).toBe("adult");
	});

	it("is 13-17 from the 13th birthday, under 13 the day before", () => {
		expect(ageStatusOn("2013-11-04", "2026-11-03")).toBe("under_13");
		expect(ageStatusOn("2013-11-04", "2026-11-04")).toBe("13_17");
	});
});

describe("isDateOfBirth", () => {
	const today = "2026-11-04";

	it("refuses dates that don't exist, aren't zero-padded, or are in the future", () => {
		expect(isDateOfBirth("2025-02-29", today)).toBe(false);
		expect(isDateOfBirth("1990-04-31", today)).toBe(false);
		expect(isDateOfBirth("1990-1-5", today)).toBe(false);
		expect(isDateOfBirth("1990-01-05T00:00", today)).toBe(false);
		expect(isDateOfBirth("2026-11-05", today)).toBe(false);
	});
});
