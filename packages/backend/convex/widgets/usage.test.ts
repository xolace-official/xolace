// @vitest-environment edge-runtime
/**
 * #958, #959: opening Xolace from a widget, and placing one, each earn a
 * one-off achievement. What can go wrong: an anonymous call earns it for
 * nobody (or crashes), a repeat awards it again or credits its sparks twice,
 * one event earns the other's badge, or the award skips the single award
 * path, so the unlock moment never plays it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { expectCode } from "../test/fixtures.helpers";
import {
	asNewUser,
	asUnauthed,
	type SeededUser,
} from "../test/harness.helpers";
import { aggregatesMock } from "../test/mocks.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** Every achievement the user holds except Joined. */
const earned = async (user: SeededUser) =>
	(
		await user.root.run((ctx) =>
			ctx.db
				.query("user_achievements")
				.withIndex("by_emotionalProfileId_and_earnedAt", (q) =>
					q.eq("emotionalProfileId", user.profileId)
				)
				.collect()
		)
	).filter((r) => r.achievementId !== "joined");
const profile = (user: SeededUser) =>
	user.root.run((ctx) =>
		ctx.db.get("emotional_profiles", user.profileId)
	) as Promise<Doc<"emotional_profiles">>;
const opened = (user: SeededUser) =>
	user.t.mutation(api.widgets.usage.record, { event: "opened" });
const placed = (user: SeededUser) =>
	user.t.mutation(api.widgets.usage.record, { event: "placed" });

describe("opened from a widget", () => {
	it("the first open earns the badge live, with its sparks", async () => {
		const user = await asNewUser();
		await opened(user);

		const rows = await earned(user);
		expect(rows.map((r) => [r.achievementId, r.source, r.sparks])).toEqual([
			["widget-opened", "live", 10],
		]);
		// Joined 10 + this 10.
		const { sparkBalance, sparksEarned } = await profile(user);
		expect({ sparkBalance, sparksEarned }).toEqual({
			sparkBalance: 20,
			sparksEarned: 20,
		});
		// The unlock moment plays it like any other live award.
		const unseen = await user.t.query(api.achievements.unlock.unseen, {});
		expect(unseen.map((b) => b.achievementId)).toContain("widget-opened");
	});

	it("later opens award nothing more and credit no more sparks", async () => {
		const user = await asNewUser();
		await opened(user);
		await opened(user);
		await opened(user);

		expect((await earned(user)).map((r) => r.achievementId)).toEqual([
			"widget-opened",
		]);
		expect((await profile(user)).sparksEarned).toBe(20);
	});

	it("is earned by the caller only", async () => {
		const user = await asNewUser();
		const other = await asNewUser();
		await opened(user);

		expect(await earned(other)).toEqual([]);
		expect((await profile(other)).sparksEarned).toBe(10);
	});

	it("refuses an unauthenticated call", async () => {
		await expectCode(
			() =>
				asUnauthed().mutation(api.widgets.usage.record, { event: "opened" }),
			"not_authenticated"
		);
	});
});

describe("placed a widget (#959)", () => {
	it("the first report earns the badge live, with its sparks", async () => {
		const user = await asNewUser();
		await placed(user);

		const rows = await earned(user);
		expect(rows.map((r) => [r.achievementId, r.source, r.sparks])).toEqual([
			["widget-placed", "live", 10],
		]);
		const { sparkBalance, sparksEarned } = await profile(user);
		expect({ sparkBalance, sparksEarned }).toEqual({
			sparkBalance: 20,
			sparksEarned: 20,
		});
		const unseen = await user.t.query(api.achievements.unlock.unseen, {});
		expect(unseen.map((b) => b.achievementId)).toContain("widget-placed");
	});

	it("later reports award nothing more and credit no more sparks", async () => {
		const user = await asNewUser();
		await placed(user);
		await placed(user);
		await placed(user);

		expect((await earned(user)).map((r) => r.achievementId)).toEqual([
			"widget-placed",
		]);
		expect((await profile(user)).sparksEarned).toBe(20);
	});

	it("refuses an unauthenticated call", async () => {
		await expectCode(
			() =>
				asUnauthed().mutation(api.widgets.usage.record, { event: "placed" }),
			"not_authenticated"
		);
	});
});

describe("placed and opened are separate", () => {
	it("each earns only its own badge", async () => {
		const placer = await asNewUser();
		const opener = await asNewUser();
		await placed(placer);
		await opened(opener);

		expect((await earned(placer)).map((r) => r.achievementId)).toEqual([
			"widget-placed",
		]);
		expect((await earned(opener)).map((r) => r.achievementId)).toEqual([
			"widget-opened",
		]);
	});

	it("both earn both, each credited once", async () => {
		const user = await asNewUser();
		await placed(user);
		await opened(user);
		await placed(user);
		await opened(user);

		expect((await earned(user)).map((r) => r.achievementId).sort()).toEqual([
			"widget-opened",
			"widget-placed",
		]);
		// Joined 10 + 10 + 10.
		expect((await profile(user)).sparksEarned).toBe(30);
	});
});
