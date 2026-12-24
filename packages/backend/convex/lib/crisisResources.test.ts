import { describe, expect, it } from "vitest";
import { COUNTRY_RESOURCES, crisisContactsFor } from "./crisisResources";

const HTTP_URL = /^https?:\/\//;

const countries = Object.values(COUNTRY_RESOURCES);
const resources = countries.flatMap((c) => c.resources);

describe("country resolution", () => {
	it("all countries have emergencyNumber", () => {
		for (const c of countries) {
			expect(c.emergencyNumber).toBeTruthy();
		}
	});
});

describe("data completeness", () => {
	it("every country has at least one resource", () => {
		for (const c of countries) {
			expect(c.resources.length).toBeGreaterThan(0);
		}
	});
});

describe("resource shape validation", () => {
	it("all resources have non-empty label and value", () => {
		for (const r of resources) {
			expect(r.label.length).toBeGreaterThan(0);
			expect(r.value.trim().length).toBeGreaterThan(0);
		}
	});

	it("url resources have values that start with http:// or https://", () => {
		for (const r of resources.filter((x) => x.type === "url")) {
			expect(r.value).toMatch(HTTP_URL);
		}
	});
});

describe("crisisContactsFor", () => {
	it("gives a known country's emergency number and priority-1 helplines", () => {
		const ghana = crisisContactsFor("GH");
		expect(ghana?.emergencyNumber).toBe("112");
		expect(ghana?.helplines.map((r) => r.value)).toEqual([
			"0800-678-678",
			"233-244-846-701",
			"233-2-444-71279",
		]);
	});

	it("returns null for a country with no list, so callers fall back to IASP", () => {
		expect(crisisContactsFor("JP")).toBeNull();
	});
});
