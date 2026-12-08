// @vitest-environment edge-runtime
/**
 * #698: what the profile's spark card reads. What can go wrong: the counters
 * or freeze stock disagree with what buyFreeze checks, the badge row shows
 * old badges first or more than three, or the count misses badges.
 */
import { describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock, revenuecatMock } from "../test/mocks.helpers";
import { awardAchievement } from "./award";
import type { AchievementId } from "./catalog";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../revenuecat", () => revenuecatMock(false));

const shelfOf = (user: SeededUser) =>
	user.t.query(api.achievements.display.shelf, {});

const earn = (user: SeededUser, ...ids: AchievementId[]) =>
	user.root.run(async (ctx) => {
		let at = Date.now();
		for (const id of ids) {
			at += 1;
			await awardAchievement(ctx, user.profileId, id, at);
		}
	});

describe("shelf", () => {
	it("shows the three latest badges, newest first, and counts them all", async () => {
		const user = await asNewUser();
		await earn(
			user,
			"first-session",
			"streak-3",
			"sat-with-it",
			"first-listen"
		);

		const shelf = await shelfOf(user);

		expect(shelf.badgeCount).toBe(5);
		expect(shelf.badges.map((b) => b.achievementId)).toEqual([
			"first-listen",
			"sat-with-it",
			"streak-3",
		]);
	});

	it("shows a bought freeze against the balance, sparks earned untouched", async () => {
		const user = await asNewUser();
		await user.root.run((ctx) =>
			ctx.db.patch("emotional_profiles", user.profileId, {
				sparkBalance: 60,
				sparksEarned: 60,
			})
		);

		await user.t.mutation(api.achievements.sparks.buyFreeze, {});

		expect(await shelfOf(user)).toMatchObject({
			balance: 10,
			earned: 60,
			freezes: 1,
		});
	});
});
