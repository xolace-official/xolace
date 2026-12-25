// @vitest-environment edge-runtime
import { describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import {
	CRISIS_RESOURCES,
	resourcesFor,
	SUPPORT_RESOURCES,
} from "../ai/safeguard";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock } from "../test/mocks.helpers";
import { countryOf } from "./country";

const GHANA = /Ghana/;

vi.mock("../lib/aggregates", () => aggregatesMock());

const stored = (user: SeededUser) =>
	user.root.run(async (ctx) => (await countryOf(ctx, user.profileId)) ?? null);

describe("preferences/country.setCountry", () => {
	it("keeps the device region, uppercased, on the caller's account only", async () => {
		const user = await asNewUser(1);
		const other = await asNewUser(2, user.root);
		await user.t.mutation(api.preferences.country.setCountry, {
			regionCode: "gb",
		});
		expect(await stored(user)).toBe("GB");
		expect(await stored(other)).toBeNull();
	});
});

describe("ai/safeguard.resourcesFor", () => {
	it("gives an unknown or unlisted country the Ghana-first fallback", () => {
		expect(resourcesFor("crisis", undefined)).toBe(CRISIS_RESOURCES);
		expect(resourcesFor("crisis", "JP")).toBe(CRISIS_RESOURCES);
		expect(resourcesFor("support", null)).toBe(SUPPORT_RESOURCES);
	});

	it("names a known country's first-line helplines and, at crisis, its emergency number", () => {
		const crisis = resourcesFor("crisis", "GB");
		expect(crisis[0]?.source).toBe("xolace_support");
		expect(crisis.map((r) => r.value)).toEqual(
			expect.arrayContaining(["0800-587-0800", "Text SHOUT to 85258", "999"])
		);
		expect(crisis.at(-1)).toMatchObject({
			label: "Emergency (United Kingdom)",
			value: "999",
		});
		expect(JSON.stringify(crisis)).not.toMatch(GHANA);
	});
});
