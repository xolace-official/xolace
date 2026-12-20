// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import { localDayKey } from "../streaks/activityLog";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock, revenuecatMock } from "../test/mocks.helpers";
import { awardAchievement } from "./award";
import type { AchievementId } from "./catalog";

const NOT_AUTHENTICATED_EITHER_CASE = /not_authenticated|Not authenticated/;

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../revenuecat", () => revenuecatMock(false));

type Shelf = Awaited<ReturnType<typeof overviewOf>>;

const overviewOf = (user: SeededUser) =>
	user.t.query(api.achievements.display.overview, {});

const earn = (user: SeededUser, ...ids: AchievementId[]) =>
	user.root.run(async (ctx) => {
		for (const id of ids) {
			await awardAchievement(ctx, user.profileId, id);
		}
	});

async function midLadderUser() {
	const user = await asNewUser();
	await earn(user, "streak-3", "showing-up-5", "first-read", "understanding-1");
	await user.root.run(async (ctx) => {
		const now = Date.now();
		await ctx.db.patch("emotional_profiles", user.profileId, {
			currentStreak: 4,
			daysShowedUp: 7,
			longestStreak: 4,
			unlockedDomains: [
				{ at: now, domain: "self" },
				{ at: now, domain: "work" },
			],
		});
		await ctx.db.insert("activity_log", {
			actionType: "reflect",
			count: 1,
			createdAt: now,
			dayKey: localDayKey(now, "UTC"),
			emotionalProfileId: user.profileId,
			updatedAt: now,
		});
		for (const slug of ["a", "b", "c"]) {
			const entryId = await ctx.db.insert("library_entries", {
				active: true,
				dek: slug,
				kind: "advice",
				lastReviewedAt: 1,
				primarySubject: "anxiety",
				readMin: 4,
				reuse: "adapted",
				slug,
				title: slug,
			});
			await ctx.db.insert("library_reads", {
				emotionalProfileId: user.profileId,
				entryId,
				finishedAt: slug === "c" ? undefined : now,
				helped: false,
				saved: false,
			});
		}
	});
	return user;
}

const row = (shelf: Shelf, category: string) =>
	shelf.categories
		.find((c) => c.category === category)
		?.achievements.map((a) => ({
			id: a.achievementId,
			...(a.earnedAt !== undefined && { earned: true }),
			...(a.progress && { progress: a.progress }),
		})) ?? [];

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(Date.UTC(2026, 11, 10, 12));
});

afterEach(() => {
	vi.useRealTimers();
});

describe("overview", () => {
	it("puts progress on each ladder's next rung only, between earned and locked", async () => {
		const shelf = await overviewOf(await midLadderUser());

		expect(row(shelf, "streak").slice(0, 3)).toEqual([
			{ earned: true, id: "streak-3" },
			{
				id: "streak-5",
				progress: { current: 4, target: 5, unit: "days in a row" },
			},
			{ id: "streak-7" },
		]);
		expect(row(shelf, "showing_up").slice(0, 3)).toEqual([
			{ earned: true, id: "showing-up-5" },
			{
				id: "showing-up-10",
				progress: { current: 7, target: 10, unit: "days showing up" },
			},
			{ id: "showing-up-25" },
		]);
		const exploring = row(shelf, "exploring");
		expect(exploring.slice(0, 2)).toEqual([
			{ earned: true, id: "first-read" },
			{
				id: "read-5",
				progress: { current: 2, target: 5, unit: "pieces read" },
			},
		]);
		expect(exploring.filter((a) => a.progress)).toHaveLength(1);
		expect(row(shelf, "understanding")).toEqual([
			{ earned: true, id: "understanding-1" },
			{
				id: "understanding-3",
				progress: { current: 2, target: 3, unit: "areas unlocked" },
			},
			{ id: "understanding-8" },
		]);
		expect(shelf.sparks.nextUp?.achievementId).toBe("streak-5");
		expect(shelf.sparks.badgeCount).toBe(5);
	});
});

describe("access", () => {
	it("shows each user only their own badges", async () => {
		const first = await midLadderUser();
		const second = await asNewUser(2, first.root);

		const shelf = await overviewOf(second);

		expect(shelf.sparks.badgeCount).toBe(1);
		expect(row(shelf, "streak")[0]).toEqual({
			id: "streak-3",
			progress: { current: 0, target: 3, unit: "days in a row" },
		});
		expect(
			(
				await second.t.query(api.achievements.display.get, {
					achievementId: "streak-3",
				})
			)?.earnedAt
		).toBeUndefined();
	});

	it("refuses an anonymous caller", async () => {
		const user = await asNewUser();
		await expect(
			user.root.query(api.achievements.display.overview, {})
		).rejects.toThrow(NOT_AUTHENTICATED_EITHER_CASE);
	});
});
