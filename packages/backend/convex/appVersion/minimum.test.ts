// @vitest-environment edge-runtime
/**
 * The minimum supported app version (required update), as the app reads it
 * and staff set it. Failure modes: the app can't read it before sign-in; a
 * non-admin sets it; a typo like "1.2O" blocks everyone; clearing it leaves
 * the old value; a change doesn't say who made it and when.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import {
	asAdmin,
	asUnauthed,
	asUser,
	makeIdentity,
} from "../test/harness.helpers";

const NUMBERS_AND_DOTS = /numbers and dots/;

const NOW = Date.UTC(2026, 11, 16, 12);
const FORBIDDEN = /forbidden|Admin role required/;

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
});
afterEach(() => {
	vi.useRealTimers();
});

describe("minimum app version (required update)", () => {
	it("reads null for both stores until staff set one, signed out too", async () => {
		const root = asUnauthed();
		expect(await root.query(api.appVersion.minimum.get, {})).toEqual({
			android: null,
			ios: null,
		});
	});

	it("gives the app each store's minimum on its own", async () => {
		const root = asUnauthed();
		await asAdmin(1, root).mutation(api.admin.appVersion.setMinimum, {
			minimum: " 1.20.0 ",
			platform: "ios",
		});
		expect(await root.query(api.appVersion.minimum.get, {})).toEqual({
			android: null,
			ios: "1.20.0",
		});
	});

	it("refuses anyone without the admin role", async () => {
		const root = asUnauthed();
		const user = asUser(1, root);
		await expect(user.query(api.admin.appVersion.get, {})).rejects.toThrow(
			FORBIDDEN
		);
		await expect(
			user.mutation(api.admin.appVersion.setMinimum, {
				minimum: "9.0.0",
				platform: "ios",
			})
		).rejects.toThrow(FORBIDDEN);
		expect(await root.query(api.appVersion.minimum.get, {})).toEqual({
			android: null,
			ios: null,
		});
	});

	it("refuses what isn't a version", async () => {
		const admin = asAdmin(1, asUnauthed());
		for (const minimum of ["", "1.2O", "v1.20", "1.20.0.1", "1..2"]) {
			await expect(
				admin.mutation(api.admin.appVersion.setMinimum, {
					minimum,
					platform: "android",
				})
			).rejects.toThrow(NUMBERS_AND_DOTS);
		}
	});

	it("keeps who set or cleared it last and when", async () => {
		const root = asUnauthed();
		await asAdmin(1, root).mutation(api.admin.appVersion.setMinimum, {
			minimum: "1.20",
			platform: "android",
		});
		vi.setSystemTime(NOW + 60_000);
		await asAdmin(2, root).mutation(api.admin.appVersion.setMinimum, {
			minimum: null,
			platform: "android",
		});

		expect(await asAdmin(3, root).query(api.admin.appVersion.get, {})).toEqual({
			android: {
				minimum: null,
				updatedAt: NOW + 60_000,
				updatedBy: makeIdentity(2).subject,
			},
			ios: { minimum: null },
		});
		expect(await root.query(api.appVersion.minimum.get, {})).toEqual({
			android: null,
			ios: null,
		});
	});
});
