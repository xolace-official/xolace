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
	it("reports a region the account doesn't hold yet, upper-cased", () => {
		expect(regionToReport(base)).toBe("GB");
	});

	it("sends nothing when the stored country already matches", () => {
		expect(regionToReport({ ...base, stored: "GB" })).toBeNull();
	});

	it("doesn't answer another device's write with this region again", () => {
		expect(
			regionToReport({ ...base, reported: "user_a:GB", stored: "US" })
		).toBeNull();
	});

	it("reports again after a failed write cleared what was reported", () => {
		expect(regionToReport({ ...base, reported: null, stored: "US" })).toBe(
			"GB"
		);
	});

	it("reports for a new account, or a new region on this device", () => {
		expect(
			regionToReport({ ...base, accountId: "user_b", reported: "user_a:GB" })
		).toBe("GB");
		expect(
			regionToReport({ ...base, region: "fr", reported: "user_a:GB" })
		).toBe("FR");
	});

	it("waits for an account and a region", () => {
		expect(regionToReport({ ...base, accountId: null })).toBeNull();
		expect(regionToReport({ ...base, region: undefined })).toBeNull();
	});
});
