// @vitest-environment edge-runtime
/**
 * The person's country, from the device's region (`preferences/country.ts`):
 * what picks the safeguard's crisis and support cards.
 *
 * Failure modes:
 *  1. A region isn't kept, or lands on someone else's account.
 *  2. Something that isn't a region code is kept.
 *  3. A country the list has no resources for is dropped, so adding it to the
 *     list later would need another write.
 *  4. Signed out, it answers instead of refusing.
 *  5. A known country's card still names Ghana's lines, or an unknown one
 *     loses the fallback.
 */
import { describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import {
	CRISIS_RESOURCES,
	resourcesFor,
	SUPPORT_RESOURCES,
} from "../ai/safeguard";
import {
	asNewUser,
	asUnauthed,
	type SeededUser,
} from "../test/harness.helpers";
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

	it("moves with the device", async () => {
		const user = await asNewUser();
		await user.t.mutation(api.preferences.country.setCountry, {
			regionCode: "GH",
		});
		await user.t.mutation(api.preferences.country.setCountry, {
			regionCode: "KE",
		});
		expect(await stored(user)).toBe("KE");
	});

	it("ignores what isn't a region code", async () => {
		const user = await asNewUser();
		for (const regionCode of ["", "419", "GBR", "g1"]) {
			await user.t.mutation(api.preferences.country.setCountry, {
				regionCode,
			});
		}
		expect(await stored(user)).toBeNull();
	});

	it("keeps a country the list has nothing for yet", async () => {
		const user = await asNewUser();
		await user.t.mutation(api.preferences.country.setCountry, {
			regionCode: "JP",
		});
		expect(await stored(user)).toBe("JP");
	});

	it("refuses when signed out", async () => {
		await expect(
			asUnauthed().mutation(api.preferences.country.setCountry, {
				regionCode: "GB",
			})
		).rejects.toThrow();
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
			expect.arrayContaining(["0800-689-5652", "Text SHOUT to 85258", "999"])
		);
		expect(crisis.at(-1)).toMatchObject({
			label: "Emergency (United Kingdom)",
			value: "999",
		});
		expect(JSON.stringify(crisis)).not.toMatch(GHANA);
	});

	it("leaves the emergency number off the support and trauma cards", () => {
		for (const set of ["support", "trauma"] as const) {
			const card = resourcesFor(set, "US");
			expect(card.some((r) => r.label.startsWith("Emergency"))).toBe(false);
			expect(card.length).toBeGreaterThan(1);
		}
	});

	it("puts Xolace first and every helpline after it", () => {
		const priorities = resourcesFor("crisis", "KE").map((r) => r.priority);
		expect(priorities).toEqual([...priorities].sort((a, b) => a - b));
		expect(priorities[0]).toBe(1);
		expect(priorities.slice(1).every((p) => p > 1)).toBe(true);
	});
});
