// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import { asAdmin, asUnauthed } from "../test/harness.helpers";

const NOW = Date.UTC(2026, 9, 21, 12);

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
});
afterEach(() => {
	vi.useRealTimers();
});

const INVALID = /whole number of minutes from 1 to 50,000/;

const usedThisMonth = (root: ReturnType<typeof asUnauthed>, seconds: number) =>
	root.run((ctx) =>
		ctx.db.insert("piece_months", { month: "2026-10", seconds })
	);

describe("Make settings (#1003)", () => {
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
		expect(await admin.query(api.admin.makeSettings.get, {})).toMatchObject({
			monthMinutes: 1.5,
			paused: "ceiling",
		});
		await admin.mutation(api.admin.makeSettings.setCeiling, { minutes: 5 });
		expect((await admin.query(api.admin.makeSettings.get, {})).paused).toBe(
			null
		);
	});
});
