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
