// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { seedMetadata, seedSession } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock, revenuecatMock } from "../test/mocks.helpers";
import { dayDetail, WEEK_MAX_MOMENTS } from "./weekDetail";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../revenuecat", () => revenuecatMock());

const NOW = new Date(2026, 10, 15, 20).getTime();
const MON = 0;
const TUE = 1;
const WED = 2;
const SUN = 6;

beforeEach(() => {
	vi.useFakeTimers({ now: NOW });
});

afterEach(() => {
	vi.useRealTimers();
});

function on(index: number, hours = 12, minutes = 0, seconds = 0, ms = 0) {
	const d = new Date(NOW);
	d.setHours(0, 0, 0, 0);
	d.setDate(d.getDate() - (SUN - index));
	d.setHours(hours, minutes, seconds, ms);
	return d.getTime();
}

interface Moment {
	createdAt: number;
	intensity?: number;
	mood?: Doc<"sessions">["postSessionMood"];
	primaryEmotion?: string;
	thematicTags?: string[];
}

async function seed(user: SeededUser, moments: Moment[]) {
	for (const { mood, ...m } of moments) {
		const sessionId = await seedSession(user.root, user.profileId, {
			createdAt: m.createdAt,
			postSessionMood: mood,
			state: "completed",
		});
		await seedMetadata(user.root, sessionId, user.profileId, m);
	}
}

const week = (user: SeededUser, withDetail?: boolean) =>
	user.t.query(
		api.profile.getWeekIntensity,
		withDetail === undefined ? {} : { withDetail }
	);

const details = async (user: SeededUser) =>
	(await week(user, true)).days.map((d) => d.detail);

describe("dayDetail", () => {
	type Row = Parameters<typeof dayDetail>[0][number];
	const moment = (over: Partial<Row> = {}): Row => ({
		createdAt: 0,
		primaryEmotion: "anxiety",
		sessionId: "s" as Row["sessionId"],
		thematicTags: ["work"],
		...over,
	});

	it("names no domain from texture or sensitive tags, or tags off the list", () => {
		const detail = dayDetail(
			[
				moment({ thematicTags: ["trauma", "abuse"] }),
				moment({ thematicTags: ["change", "conflict"] }),
				moment({ thematicTags: ["not-a-tag"] }),
				moment({ thematicTags: [] }),
			],
			"lighter"
		);
		expect(detail).toEqual({
			ended: "lighter",
			moments: 4,
			topDomain: null,
			topEmotion: "anxiety",
		});
	});
});

describe("getWeekIntensity withDetail", () => {
	it("sends no detail unless asked, as shipped builds expect", async () => {
		const user = await asNewUser();
		await seed(user, [{ createdAt: on(MON), mood: "lighter" }]);
		for (const asked of [undefined, false]) {
			const result = await week(user, asked);
			expect(result.days.every((d) => !("detail" in d))).toBe(true);
		}
		const { days, ...rest } = await week(user, true);
		const { days: plainDays, ...plainRest } = await week(user);
		expect(rest).toEqual(plainRest);
		expect(days.map(({ detail: _, ...d }) => d)).toEqual(plainDays);
	});

	it("says nothing of how a day ended when its last moment wasn't answered", async () => {
		const user = await asNewUser();
		await seed(user, [
			{ createdAt: on(MON, 9) },
			{ createdAt: on(MON, 15), mood: "unsure" },
			{ createdAt: on(TUE, 9), mood: "lighter" },
			{ createdAt: on(TUE, 15) },
		]);
		const result = await details(user);
		expect(result[MON]).toMatchObject({ ended: null, moments: 2 });
		expect(result[TUE]).toMatchObject({ ended: null, moments: 2 });
	});

	it("splits days at midnight exactly as the bars do", async () => {
		const user = await asNewUser();
		await seed(user, [
			{ createdAt: on(MON, 23, 59, 59, 999), intensity: 2, mood: "heavier" },
			{ createdAt: on(TUE, 0), intensity: 8, mood: "lighter" },
			{ createdAt: on(TUE, 0, 0, 0, 1), intensity: 6, mood: "same" },
		]);
		const result = await week(user, true);
		expect(result.days[MON]).toMatchObject({
			detail: { ended: "heavier", moments: 1 },
			intensity: 2,
		});
		expect(result.days[TUE]).toMatchObject({
			detail: { ended: "same", moments: 2 },
			intensity: 7,
		});
		for (const day of result.days) {
			expect(day.detail === undefined).toBe(day.intensity === null);
		}
	});

	it("reads only the caller's moments", async () => {
		const user = await asNewUser(1);
		const other = await asNewUser(2, user.root);
		await seed(other, [{ createdAt: on(MON), mood: "lighter" }]);
		expect((await details(user)).filter(Boolean)).toHaveLength(0);
	});

	async function seedRows(
		user: SeededUser,
		counts: { mon: number; tue: number; wed?: number }
	) {
		const sessionId = await seedSession(user.root, user.profileId, {
			createdAt: on(MON),
			postSessionMood: "lighter",
			state: "completed",
		});
		const rows = [
			...Array.from({ length: counts.mon }, (_, i) => on(MON, 1, 0, i)),
			...Array.from({ length: counts.tue }, (_, i) => on(TUE, 1, 0, i)),
			...Array.from({ length: counts.wed ?? 0 }, (_, i) => on(WED, 1, 0, i)),
		];
		await user.root.run(async (ctx) => {
			for (const createdAt of rows) {
				await ctx.db.insert("emotional_metadata", {
					classifierVersion: "test-v1",
					createdAt,
					emotionalProfileId: user.profileId,
					intensity: 5,
					primaryEmotion: "anxiety",
					primaryEmotionConfidence: 0.8,
					riskFlag: false,
					sessionId,
					specificity: 0.7,
					thematicTags: ["work"],
					userLanguageTags: [],
				});
			}
		});
	}

	it("gives no detail to a day the read cap cut through", async () => {
		const user = await asNewUser();
		await seedRows(user, { mon: WEEK_MAX_MOMENTS - 5, tue: 10 });
		const result = await week(user, true);
		expect(result.days[MON].detail).toMatchObject({
			moments: WEEK_MAX_MOMENTS - 5,
		});
		expect(result.days[TUE].intensity).toBe(5);
		expect(result.days[TUE].detail).toBeUndefined();
	});
});
