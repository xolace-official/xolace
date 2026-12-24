// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock, revenuecatMock } from "../test/mocks.helpers";
import { must } from "../test/must.helpers";
import type { ActivityActionType } from "./activityLog";
import { settleStreak, streakState } from "./state";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../revenuecat", () => revenuecatMock(false));

const DAY = 24 * 60 * 60 * 1000;
const BASE = Date.UTC(2026, 0, 5, 12);
const at = (day: number) => BASE + day * DAY;

const record = (
	user: SeededUser,
	day: number,
	actionType: ActivityActionType = "vent",
	base = BASE
) =>
	user.t.mutation(internal.streaks.manual.recordActivityManual, {
		actionType,
		emotionalProfileId: user.profileId,
		timestamp: base + day * DAY,
	});
const profile = (user: SeededUser) =>
	user.root.run((ctx) =>
		ctx.db.get("emotional_profiles", user.profileId)
	) as Promise<Doc<"emotional_profiles">>;
const setFreezes = (user: SeededUser, streakFreezes: number) =>
	user.root.run((ctx) =>
		ctx.db.patch("emotional_profiles", user.profileId, { streakFreezes })
	);
const frozen = (user: SeededUser) =>
	user.root.run(async (ctx) =>
		(
			await ctx.db
				.query("frozen_days")
				.withIndex("by_emotionalProfileId_and_dayKey", (q) =>
					q.eq("emotionalProfileId", user.profileId)
				)
				.collect()
		).map((f) => f.dayKey)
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
const settleAt = (user: SeededUser, day: number) =>
	user.root.run(async (ctx) => {
		await settleStreak(
			ctx,
			must(
				await ctx.db.get("emotional_profiles", user.profileId),
				"the profile"
			),
			at(day)
		);
	});

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(Date.UTC(2026, 11, 10, 12));
});

afterEach(() => {
	vi.useRealTimers();
});

describe("streak freeze (#434)", () => {
	it("one missed day with a freeze: streak holds, frozen day written, freeze spent", async () => {
		const user = await asNewUser();
		await record(user, 0);
		await record(user, 1);
		await setFreezes(user, 1);

		expect((await stateAt(user, 3)).streak).toBe(2);
		await settleAt(user, 3);
		expect(await frozen(user)).toEqual(["2026-01-07"]);
		expect((await profile(user)).streakFreezes).toBe(0);

		await settleAt(user, 3);
		expect(await frozen(user)).toEqual(["2026-01-07"]);
		expect((await stateAt(user, 3)).streak).toBe(2);
	});

	it("a gap wider than the freezes on hand lapses and spends nothing", async () => {
		const user = await asNewUser();
		await record(user, 0);
		await setFreezes(user, 1);
		expect((await stateAt(user, 3)).streak).toBe(0);
		await settleAt(user, 3);
		expect(await frozen(user)).toEqual([]);
		expect((await profile(user)).streakFreezes).toBe(1);
	});
});
