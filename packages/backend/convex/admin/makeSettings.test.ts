// @vitest-environment edge-runtime
/**
 * Staff's Make settings (#1003): the switch and the monthly ceiling as the
 * admin reads and sets them. Failure modes: a non-admin reads or changes
 * them; the defaults don't show before anyone set a value; a change doesn't
 * record who made it and when; the ceiling is removed, zeroed, fractional or
 * past its maximum; month to date or the reason Make is paused reads wrong.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import {
	asAdmin,
	asUnauthed,
	asUser,
	makeIdentity,
} from "../test/harness.helpers";

const NOW = Date.UTC(2026, 9, 21, 12);

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
});
afterEach(() => {
	vi.useRealTimers();
});

const FORBIDDEN = /forbidden|Admin role required/;
const INVALID = /whole number of minutes from 1 to 50,000/;

/** Requested seconds already held or charged in a UTC month. */
const usedThisMonth = (root: ReturnType<typeof asUnauthed>, seconds: number) =>
	root.run((ctx) =>
		ctx.db.insert("piece_months", { month: "2026-10", seconds })
	);

describe("Make settings (#1003)", () => {
	it("refuses anyone without the admin role", async () => {
		const root = asUnauthed();
		const user = asUser(1, root);
		await expect(user.query(api.admin.makeSettings.get, {})).rejects.toThrow(
			FORBIDDEN
		);
		await expect(
			user.mutation(api.admin.makeSettings.setOn, { on: false })
		).rejects.toThrow(FORBIDDEN);
		await expect(
			user.mutation(api.admin.makeSettings.setCeiling, { minutes: 10 })
		).rejects.toThrow(FORBIDDEN);
	});

	it("shows the coded defaults until an admin sets a value", async () => {
		const settings = await asAdmin().query(api.admin.makeSettings.get, {});
		expect(settings).toEqual({
			ceiling: { minutes: 1000 },
			make: { on: true },
			monthMinutes: 0,
			paused: null,
			planMinutes: 1100,
		});
	});

	it("keeps each setting's latest value, who set it and when", async () => {
		const root = asUnauthed();
		await asAdmin(1, root).mutation(api.admin.makeSettings.setOn, {
			on: false,
		});
		vi.setSystemTime(NOW + 60_000);
		await asAdmin(2, root).mutation(api.admin.makeSettings.setCeiling, {
			minutes: 400,
		});
		await asAdmin(2, root).mutation(api.admin.makeSettings.setCeiling, {
			minutes: 450,
		});

		const settings = await asAdmin(3, root).query(
			api.admin.makeSettings.get,
			{}
		);
		expect(settings.make).toEqual({
			on: false,
			updatedAt: NOW,
			updatedBy: makeIdentity(1).subject,
		});
		expect(settings.ceiling).toEqual({
			minutes: 450,
			updatedAt: NOW + 60_000,
			updatedBy: makeIdentity(2).subject,
		});
		expect(settings.paused).toBe("switch");
	});

	it("never removes the ceiling or takes nonsense", async () => {
		const admin = asAdmin();
		for (const minutes of [0, -5, 2.5, 50_001, Number.NaN]) {
			await expect(
				admin.mutation(api.admin.makeSettings.setCeiling, { minutes })
			).rejects.toThrow(INVALID);
		}
		await admin.mutation(api.admin.makeSettings.setCeiling, {
			minutes: 50_000,
		});
		expect(
			(await admin.query(api.admin.makeSettings.get, {})).ceiling.minutes
		).toBe(50_000);
	});

	it("says month to date and when the ceiling pauses Make", async () => {
		const root = asUnauthed();
		const admin = asAdmin(1, root);
		await usedThisMonth(root, 90);
		await admin.mutation(api.admin.makeSettings.setCeiling, { minutes: 4 });
		// 2.5 left: under the longest piece's 3.
		expect(await admin.query(api.admin.makeSettings.get, {})).toMatchObject({
			monthMinutes: 1.5,
			paused: "ceiling",
		});
		// 3.5 left.
		await admin.mutation(api.admin.makeSettings.setCeiling, { minutes: 5 });
		expect((await admin.query(api.admin.makeSettings.get, {})).paused).toBe(
			null
		);
	});
});
