// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import {
	classificationArgs,
	expectCode,
	seedMetadata,
	seedSession,
} from "../test/fixtures.helpers";
import {
	asNewUser,
	asUnauthed,
	type SeededUser,
} from "../test/harness.helpers";
import { aggregatesMock, revenuecatMock } from "../test/mocks.helpers";
import {
	MIN_USUAL_DAYS,
	quantile,
	USUAL_MAX_MOMENTS,
	USUAL_WINDOW_DAYS,
	usualBand,
} from "./intensity";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../revenuecat", () => revenuecatMock());

const NOW = new Date(2026, 10, 15, 20).getTime();

beforeEach(() => {
	vi.useFakeTimers({ now: NOW });
});

afterEach(() => {
	vi.useRealTimers();
});

function at(offset: number, hours = 12, minutes = 0, seconds = 0, ms = 0) {
	const d = new Date(NOW);
	d.setHours(0, 0, 0, 0);
	d.setDate(d.getDate() + offset);
	d.setHours(hours, minutes, seconds, ms);
	return d.getTime();
}

interface Moment {
	createdAt: number;
	intensity: number;
}

const daily = (values: number[]): Moment[] =>
	values.map((intensity, i) => ({ createdAt: at(-i), intensity }));

async function seed(user: SeededUser, moments: Moment[]) {
	for (const m of moments) {
		const sessionId = await seedSession(user.root, user.profileId, {
			createdAt: m.createdAt,
			state: "completed",
		});
		await seedMetadata(user.root, sessionId, user.profileId, m);
	}
}

const band = (user: SeededUser) =>
	user.t.query(api.profile.intensity.getUsualBand, {});

describe("usualBand", () => {
	it("is null one day short of the minimum, and a band at it", () => {
		const values = [1, 2, 3, 4, 5, 6, 7];
		expect(MIN_USUAL_DAYS).toBe(values.length);
		expect(usualBand(daily(values.slice(1)))).toBeNull();
		expect(usualBand(daily(values))).toEqual({
			days: 7,
			high: 5.5,
			low: 2.5,
			median: 4,
		});
	});

	it("needs days, not moments: many moments on few days is no band", () => {
		const moments = Array.from({ length: 30 }, (_, i) => ({
			createdAt: at(-(i % (MIN_USUAL_DAYS - 1)), 1 + (i % 20)),
			intensity: 1 + (i % 10),
		}));
		expect(usualBand(moments)).toBeNull();
	});
});

describe("profile.intensity.getUsualBand", () => {
	it("refuses a signed-out caller", async () => {
		await expectCode(
			() => asUnauthed().query(api.profile.intensity.getUsualBand, {}),
			"not_authenticated"
		);
	});

	it("uses all four weeks: every day from today back 27 days counts", async () => {
		const user = await asNewUser();
		const inside = Array.from({ length: USUAL_WINDOW_DAYS }, (_, i) => ({
			createdAt: at(-i),
			intensity: 1 + (i % 10),
		}));
		await seed(user, inside);

		const expected = usualBand(inside);
		expect(expected?.days).toBe(USUAL_WINDOW_DAYS);
		expect(await band(user)).toEqual(expected);
	});

	it("moves its window's edge at the client's now, not at the clock", async () => {
		const user = await asNewUser();
		await seed(
			user,
			Array.from({ length: USUAL_WINDOW_DAYS }, (_, i) => ({
				createdAt: at(-i),
				intensity: 1 + (i % 10),
			}))
		);
		const days = async (now: number) =>
			(await user.t.query(api.profile.intensity.getUsualBand, { now }))?.days;

		expect(await days(at(0))).toBe(USUAL_WINDOW_DAYS);
		expect(await days(at(1))).toBe(USUAL_WINDOW_DAYS - 1);
	});

	it("reads only the caller's moments", async () => {
		const user = await asNewUser(1);
		const other = await asNewUser(2, user.root);
		await seed(other, daily([9, 9, 9, 9, 9, 9, 9, 9]));
		expect(await band(user)).toBeNull();
		await seed(user, daily([2, 2, 2, 2, 2, 2, 2]));
		expect(await band(user)).toMatchObject({ days: 7, median: 2 });
	});
	it("buckets days exactly as getWeekIntensity does, at midnight", async () => {
		const user = await asNewUser();
		const moments = [0, 1, 2, 3, 4, 5, 6].flatMap((i) => [
			{ createdAt: at(-i, 0), intensity: 1 + i },
			{ createdAt: at(-i, 23, 59, 59, 999), intensity: 3 + i },
		]);
		await seed(user, moments);

		const week = await user.t.query(api.profile.getWeekIntensity, {});
		const bars = week.days.map((d) => d.intensity);
		expect(bars.every((b) => b !== null)).toBe(true);

		const sorted = (bars as number[]).sort((a, b) => a - b);
		expect(await band(user)).toEqual({
			days: 7,
			high: quantile(sorted, 0.75),
			low: quantile(sorted, 0.25),
			median: quantile(sorted, 0.5),
		});
		expect(sorted).toEqual([2, 3, 4, 5, 6, 7, 8]);
	});

	it("leaves out the oldest day when the read cap cuts through it", async () => {
		const user = await asNewUser();
		const perDay = (USUAL_MAX_MOMENTS - 8) / 8;
		const steady = Array.from({ length: 8 }, (_, day) =>
			Array.from({ length: perDay }, (_moment, n) => ({
				createdAt: at(-day, 1, 0, n),
				intensity: 5,
			}))
		).flat();
		const oldestDay = Array.from({ length: 20 }, (_, i) => ({
			createdAt: at(-8, 1, 0, i),
			intensity: i >= 12 ? 10 : 1,
		}));
		const all = [...steady, ...oldestDay];
		expect(all.length).toBeGreaterThan(USUAL_MAX_MOMENTS);
		await user.root.run(async (ctx) => {
			const sessionId = await ctx.db.insert("sessions", {
				createdAt: NOW,
				emotionalProfileId: user.profileId,
				entryType: "open_prompt",
				kept: true,
				state: "completed",
				updatedAt: NOW,
			});
			for (const m of all) {
				await ctx.db.insert("emotional_metadata", {
					...classificationArgs({
						emotionalProfileId: user.profileId,
						sessionId,
					}),
					...m,
				});
			}
		});

		expect(await band(user)).toEqual({ days: 8, high: 5, low: 5, median: 5 });
	});
});
