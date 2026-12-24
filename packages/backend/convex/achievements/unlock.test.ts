// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock, revenuecatMock } from "../test/mocks.helpers";
import { awardAchievement } from "./award";
import type { AchievementId } from "./catalog";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../revenuecat", () => revenuecatMock(false));

const unseenOf = (user: SeededUser) =>
	user.t.query(api.achievements.unlock.unseen, {});

const earn = (user: SeededUser, ...ids: AchievementId[]) =>
	user.root.run(async (ctx) => {
		let at = Date.now();
		for (const id of ids) {
			at += 1;
			await awardAchievement(ctx, user.profileId, id, at);
		}
	});

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(Date.UTC(2026, 11, 10, 12));
});

afterEach(() => {
	vi.useRealTimers();
});

describe("unseen", () => {
	it("never lists a backfilled badge", async () => {
		const user = await asNewUser();
		await user.root.run(async (ctx) => {
			await ctx.db.insert("user_achievements", {
				achievementId: "streak-3",
				earnedAt: 1,
				emotionalProfileId: user.profileId,
				source: "backfill",
				sparks: 15,
			});
		});

		const ids = (await unseenOf(user)).map((a) => a.achievementId);

		expect(ids).toEqual(["joined"]);
	});

	it("shows each user only their own badges", async () => {
		const a = await asNewUser(1);
		const b = await asNewUser(2, a.root);
		await earn(a, "first-session");

		const ids = (await unseenOf(b)).map((x) => x.achievementId);

		expect(ids).toEqual(["joined"]);
	});
});

describe("markSeen", () => {
	it("can't stamp another user's badges", async () => {
		const a = await asNewUser(1);
		const b = await asNewUser(2, a.root);
		const theirs = await unseenOf(a);

		await b.t.mutation(api.achievements.unlock.markSeen, {
			ids: theirs.map((x) => x.id),
		});

		expect(await unseenOf(a)).toHaveLength(1);
	});
});
