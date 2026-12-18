// @vitest-environment edge-runtime
/**
 * #439, #700: streak milestones. Badge pushes replaced their push, so what can
 * go wrong now: a milestone still pushes on its own, a milestone day with no
 * badge rung (400) pushes anything, savers stop earning, or the copy the
 * 7/30/100 badges carry drifts.
 */
import { describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock, noopJob, revenuecatMock } from "../test/mocks.helpers";
import { must } from "../test/must.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../revenuecat", () => revenuecatMock(false));
// Assert at the enqueue boundary: convex-test runs `runAfter(0)` jobs on a
// real setTimeout, and one that logs after the file finishes trips Vitest's
// "Closing rpc while onUserConsoleLog was pending".
vi.mock("../notifications", async (orig) => ({
	...(await orig<typeof import("../notifications")>()),
	schedule: noopJob(),
}));
vi.mock("../streamSetup", async (orig) => ({
	...(await orig<typeof import("../streamSetup")>()),
	addToXolaceChannel: noopJob(),
}));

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
const setPrefs = (
	user: SeededUser,
	notifications: Partial<Doc<"preferences">["notifications"]>
) =>
	user.root.run(async (ctx) => {
		const p = must(
			await ctx.db
				.query("preferences")
				.withIndex("by_profile", (q) =>
					q.eq("emotionalProfileId", user.profileId)
				)
				.unique(),
			"the preferences row"
		);
		await ctx.db.patch("preferences", p._id, {
			notifications: { ...p.notifications, ...notifications },
		});
	});
const savers = async (user: SeededUser) =>
	(
		await user.root.run((ctx) =>
			ctx.db.get("emotional_profiles", user.profileId)
		)
	)?.streakSavers;
const scheduledPushes = (user: SeededUser) =>
	user.root.run(async (ctx) =>
		(await ctx.db.system.query("_scheduled_functions").collect())
			.map((f) => f.args[0] as { type?: string; content?: string })
			.filter((a) => a.type === "streak_milestone")
			.map((a) => a.content)
	);

describe("streak milestones after badge pushes (#700)", () => {
	it("never push on their own: savers still earn, silently", async () => {
		const user = await asNewUser();
		await setPrefs(user, { enabled: true, milestone: true });
		await recordDays(user, 0, 7);
		expect(await scheduledPushes(user)).toEqual([]);
		expect(await savers(user)).toBe(1);
	});
});
