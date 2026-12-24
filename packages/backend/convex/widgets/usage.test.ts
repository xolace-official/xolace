// @vitest-environment edge-runtime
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
});

describe("placed and opened are separate", () => {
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
		expect((await profile(user)).sparksEarned).toBe(30);
	});
});
