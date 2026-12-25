import { describe, expect, it } from "vitest";
import {
	COUNTRY_RESOURCES,
	type CountryCode,
	crisisContactsFor,
	type Resource,
} from "./crisisResources";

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

/** Calling code, trunk prefix, and the numbers a phone in the country can dial, digits only. */
const DIALING: Record<
	CountryCode,
	{ code: string; national: RegExp; trunk: string }
> = {
	AU: { code: "61", national: /^(?:1[38]00\d{6}|0[2-478]\d{8})$/, trunk: "0" },
	CA: { code: "1", national: /^1?[2-9]\d{2}[2-9]\d{6}$/, trunk: "" },
	DE: { code: "49", national: /^0[1-9]\d{7,10}$/, trunk: "0" },
	FR: { code: "33", national: /^0[1-9]\d{8}$/, trunk: "0" },
	GB: { code: "44", national: /^0[1-9]\d{8,9}$/, trunk: "0" },
	GH: { code: "233", national: /^0[2358]\d{8}$/, trunk: "0" },
	KE: { code: "254", national: /^0(?:[17]\d{8}|800\d{6})$/, trunk: "0" },
	NG: { code: "234", national: /^0(?:[789]\d{9}|800\d{8})$/, trunk: "0" },
	US: { code: "1", national: /^1?[2-9]\d{2}[2-9]\d{6}$/, trunk: "" },
	ZA: { code: "27", national: /^0[1-8]\d{8}$/, trunk: "0" },
};
const SHORT_CODE = /^[1-9]\d{1,5}$/;
const PHONE_VALUE = /^\+?\d+(?:-\d+)*$/;
const TEXT_VALUE = /^Text (?:[A-Z]+ to )?(\d+(?:-\d+)*)$/;

function dials(country: CountryCode, value: string): boolean {
	if (!PHONE_VALUE.test(value)) {
		return false;
	}
	const { code, national, trunk } = DIALING[country];
	const digits = value.replaceAll("-", "");
	if (digits.startsWith("+")) {
		return (
			digits.startsWith(`+${code}`) &&
			national.test(trunk + digits.slice(code.length + 1))
		);
	}
	return SHORT_CODE.test(digits) || national.test(digits);
}

/** The number a phone or text entry opens the dialer or Messages with. */
const numberOf = ({ type, value }: Resource) =>
	type === "text" ? (value.match(TEXT_VALUE)?.[1] ?? "") : value;

/**
 * Lines that don't dial and nobody could confirm on 2026-12-25, kept until the owner
 * decides: a `+` would only make an unverified number ring. The list may shrink, never grow.
 */
const UNDIALABLE = ["233-244-846-701", "233-2-444-71279", "002341-912-5106"];

describe("dialable links", () => {
	it("every phone and text entry dials from inside its country", () => {
		const codes = Object.keys(COUNTRY_RESOURCES) as CountryCode[];
		const broken = codes.flatMap((code) =>
			COUNTRY_RESOURCES[code].resources
				.filter((r) => r.type === "phone" || r.type === "text")
				.filter((r) => !dials(code, numberOf(r)))
				.map((r) => r.value)
		);
		expect(broken).toEqual(UNDIALABLE);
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
