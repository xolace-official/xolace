// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import { expectCode } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock } from "../test/mocks.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());
// Account deletion's push teardown: the component isn't registered in tests.
vi.mock("../lib/pushNotifications", async (orig) => ({
	...(await orig<typeof import("../lib/pushNotifications")>()),
	profilePushDevices: async () => [],
	pushNotifications: { removeToken: async () => null },
}));

const NOW = Date.UTC(2026, 10, 4, 12);

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

const declare = (user: SeededUser, dateOfBirth: string) =>
	user.t.mutation(api.age.declarations.declare, {
		appVersion: "1.15.0",
		dateOfBirth,
		platform: "ios",
		promptVersion: "xolacer_chat.v1",
		surface: "xolacer_chat",
	});

const rows = (user: SeededUser) =>
	user.root.run((ctx) =>
		ctx.db
			.query("age_declarations")
			.withIndex("by_user_declared", (q) => q.eq("userId", user.userId))
			.collect()
	);

const setTimezone = (user: SeededUser, timezone: string) =>
	user.root.run(async (ctx) => {
		const preferences = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.unique();
		if (!preferences) {
			throw new Error("getOrCreate made no preferences row");
		}
		await ctx.db.patch("preferences", preferences._id, {
			notifications: { ...preferences.notifications, timezone },
		});
	});

const status = async (user: SeededUser) =>
	(await user.t.query(api.age.declarations.status, {})).status;

describe("age.declarations", () => {
	it("lets the first date stand: a repeat writes nothing, a different date is refused", async () => {
		const user = await asNewUser();
		await declare(user, "2010-05-01");

		expect(await declare(user, "2010-05-01")).toEqual({ status: "13_17" });
		await expectCode(() => declare(user, "1990-05-01"), "age_already_declared");

		expect(await rows(user)).toHaveLength(1);
		expect(await status(user)).toBe("13_17");
	});

	it("refuses a date that isn't a real date of birth", async () => {
		const user = await asNewUser();

		await expectCode(
			() => declare(user, "2027-01-01"),
			"invalid_date_of_birth"
		);
		await expectCode(
			() => declare(user, "1990-02-30"),
			"invalid_date_of_birth"
		);
		expect(await rows(user)).toEqual([]);
	});

	it("counts age on the user's own day, not UTC's", async () => {
		const there = await asNewUser(1);
		const here = await asNewUser(2, there.root);
		await setTimezone(there, "Pacific/Kiritimati");
		await declare(there, "2008-11-05");
		await declare(here, "2008-11-05");

		expect(await status(there)).toBe("adult");
		expect(await status(here)).toBe("13_17");
	});

	it("turns 18 when the client's now reaches the birthday, not the clock", async () => {
		const user = await asNewUser();
		await declare(user, "2008-11-05");
		const statusAt = async (now: number) =>
			(await user.t.query(api.age.declarations.status, { now })).status;

		expect(await statusAt(NOW)).toBe("13_17");
		expect(await statusAt(Date.UTC(2026, 10, 5, 0, 30))).toBe("adult");
	});

	it("survives a data wipe and goes with account deletion", async () => {
		const user = await asNewUser();
		await declare(user, "1990-05-01");

		await user.root.mutation(internal.jobs.dataWipe.wipe, {
			emotionalProfileId: user.profileId,
		});
		expect(await status(user)).toBe("adult");

		await user.root.run((ctx) =>
			ctx.db.patch("users", user.userId, { accountStatus: "purging" })
		);
		await user.root.mutation(internal.jobs.accountDeletion.purgeUser, {
			userId: user.userId,
		});
		expect(await rows(user)).toEqual([]);
	});
});

describe("devTools.clearAgeDeclarations", () => {
	afterEach(() => {
		process.env.DEV_TOOLS_ENABLED = undefined;
	});

	it("does nothing without DEV_TOOLS_ENABLED", async () => {
		const user = await asNewUser();
		await declare(user, "1990-05-01");

		await expect(
			user.t.mutation(api.devTools.clearAgeDeclarations, {})
		).rejects.toThrow("Dev tools are disabled");
		expect(await status(user)).toBe("adult");
	});
});
