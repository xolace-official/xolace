// @vitest-environment edge-runtime
import { describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock, revenuecatMock } from "../test/mocks.helpers";
import { must } from "../test/must.helpers";
import { reviveStreak } from "./revive";
import { streakState } from "./state";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../revenuecat", () => revenuecatMock(false));

const DAY = 24 * 60 * 60 * 1000;
const BASE = Date.UTC(2026, 0, 5, 12);
const at = (day: number) => BASE + day * DAY;

const record = (user: SeededUser, day: number) =>
	user.t.mutation(internal.streaks.manual.recordActivityManual, {
		actionType: "vent",
		emotionalProfileId: user.profileId,
		timestamp: at(day),
	});
const recordDays = async (user: SeededUser, from: number, to: number) => {
	for (let d = from; d < to; d++) {
		await record(user, d);
	}
};
const profile = (user: SeededUser) =>
	user.root.run((ctx) =>
		ctx.db.get("emotional_profiles", user.profileId)
	) as Promise<Doc<"emotional_profiles">>;
const patch = (user: SeededUser, fields: Partial<Doc<"emotional_profiles">>) =>
	user.root.run((ctx) =>
		ctx.db.patch("emotional_profiles", user.profileId, fields)
	);
const stateAt = (user: SeededUser, day: number) =>
	user.root.run(async (ctx) =>
		streakState(
			ctx,
			must(
				await ctx.db.get("emotional_profiles", user.profileId),
				"the profile"
			),
			at(day)
		)
	);
const reviveAt = (user: SeededUser, day: number) =>
	user.root.run(async (ctx) =>
		reviveStreak(
			ctx,
			must(
				await ctx.db.get("emotional_profiles", user.profileId),
				"the profile"
			),
			at(day)
		)
	);
const rowCounts = (user: SeededUser) =>
	user.root.run(async (ctx) => ({
		frozen: (await ctx.db.query("frozen_days").collect()).length,
		logDays: (await ctx.db.query("activity_log").collect()).map(
			(r) => r.dayKey
		),
	}));

describe("streak-saver earning (#435)", () => {
	it("earns one at 7, capped at 1 outstanding through 30", async () => {
		const user = await asNewUser();
		await recordDays(user, 0, 6);
		expect((await profile(user)).streakSavers ?? 0).toBe(0);
		await record(user, 6);
		expect((await profile(user)).streakSavers).toBe(1);
		await recordDays(user, 7, 30);
		expect((await profile(user)).currentStreak).toBe(30);
		expect((await profile(user)).streakSavers).toBe(1);
	});
});

describe("streak revive (#435)", () => {
	it("restores the exact prior streak the day after the missed day, leaving the gap unlogged", async () => {
		const user = await asNewUser();
		await recordDays(user, 0, 5);
		await patch(user, { streakSavers: 1 });

		const broken = await stateAt(user, 6);
		expect(broken.streak).toBe(0);
		expect(broken.revive).toEqual({ gapDay: "2026-01-10", streak: 5 });

		await reviveAt(user, 6);
		expect((await stateAt(user, 6)).streak).toBe(5);
		expect((await profile(user)).streakSavers).toBe(0);
		const rows = await rowCounts(user);
		expect(rows.logDays).not.toContain("2026-01-10");
		expect(rows.frozen).toBe(0);

		await record(user, 6);
		expect((await profile(user)).currentStreak).toBe(6);
	});

	it("acting on the break day before reviving still restores the run", async () => {
		const user = await asNewUser();
		await recordDays(user, 0, 5);
		await patch(user, { streakSavers: 1 });
		await record(user, 6);
		expect((await profile(user)).currentStreak).toBe(1);
		expect((await stateAt(user, 6)).revive).toEqual({
			gapDay: "2026-01-10",
			streak: 6,
		});

		await reviveAt(user, 6);
		expect((await stateAt(user, 6)).streak).toBe(6);
		await record(user, 7);
		expect((await profile(user)).currentStreak).toBe(7);
	});

	it("acting first then reviving earns the same as reviving first", async () => {
		const user = await asNewUser();
		await recordDays(user, 0, 6);
		await patch(user, { streakSavers: 1 });
		await record(user, 7);
		await reviveAt(user, 7);
		const p = await profile(user);
		expect(p.currentStreak).toBe(7);
		expect(p.streakSavers).toBe(1);
	});

	it("a revived day restarts the freeze count, like a frozen day", async () => {
		const user = await asNewUser();
		await recordDays(user, 0, 4);
		await patch(user, { streakSavers: 1 });
		await reviveAt(user, 5);
		await recordDays(user, 5, 8);
		expect((await profile(user)).currentStreak).toBe(7);
		expect((await profile(user)).streakFreezes ?? 0).toBe(0);
	});

	it("is gone once the window passes", async () => {
		const user = await asNewUser();
		await recordDays(user, 0, 5);
		await patch(user, { streakSavers: 1 });
		expect((await stateAt(user, 7)).revive).toBeUndefined();
		await expect(reviveAt(user, 7)).rejects.toThrow();
		expect((await profile(user)).streakSavers).toBe(1);
	});

	it("needs a saver", async () => {
		const user = await asNewUser();
		await recordDays(user, 0, 5);
		expect((await stateAt(user, 6)).revive).toBeUndefined();
		await expect(reviveAt(user, 6)).rejects.toThrow();
	});

	it("is unavailable while a freeze covers the gap", async () => {
		const user = await asNewUser();
		await recordDays(user, 0, 5);
		await patch(user, { streakFreezes: 1, streakSavers: 1 });
		const state = await stateAt(user, 6);
		expect(state.streak).toBe(5);
		expect(state.revive).toBeUndefined();
		await expect(reviveAt(user, 6)).rejects.toThrow();
		expect((await profile(user)).streakSavers).toBe(1);
	});

	it("can't be spent twice on the same break", async () => {
		const user = await asNewUser();
		await recordDays(user, 0, 5);
		await patch(user, { streakSavers: 1 });
		await reviveAt(user, 6);
		await patch(user, { streakSavers: 1 });
		expect((await stateAt(user, 6)).revive).toBeUndefined();
		await expect(reviveAt(user, 6)).rejects.toThrow();
	});
});
