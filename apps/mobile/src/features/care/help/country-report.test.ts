import { describe, expect, it } from "vitest";

import { regionToReport } from "@/features/care/help/country-report";

// What can go wrong: two devices on one account with different regions answer
// each other's write forever; a failed report is never retried; a new account
// or a new region on this device isn't reported.

const base = {
	accountId: "user_a",
	region: "gb",
	reported: null,
	stored: undefined,
};

describe("regionToReport", () => {
	it("doesn't answer another device's write with this region again", () => {
		expect(
			regionToReport({ ...base, reported: "user_a:GB", stored: "US" })
		).toBeNull();
	});
});
