// @vitest-environment edge-runtime
/**
 * The memory cost ledger (#1076), recorded through its one seam and read
 * the way admin reads it. Failure modes: a cost in the wrong unit, tier,
 * feature or month; a duplicate event counted twice; totals that miss a
 * user; the monthly rollups dying with the request log; a wipe or
 * account deletion leaving the user's rows, or a call that started before
 * one bringing them back when it reports late.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import { asAdmin, asNewUser, type SeededUser } from "../test/harness.helpers";
import type { MemoryCostEvent } from "./costLedger";

const plus = vi.hoisted(() => ({ on: false }));
const mocks = vi.hoisted(() => () => import("../test/mocks.helpers"));
vi.mock("../lib/aggregates", async () => (await mocks()).aggregatesMock());
vi.mock("../posthog", async () => (await mocks()).posthogMock());
vi.mock("../rag", async () => (await mocks()).ragMock());
vi.mock("../revenuecat", async () =>
	(await mocks()).revenuecatMock(() => plus.on)
);
// Account deletion's push-device step calls a component convex-test doesn't
// register; the ledger is what's under test.
vi.mock("../lib/pushNotifications", async (orig) => ({
	...(await orig<typeof import("../lib/pushNotifications")>()),
	profilePushDevices: async () => [],
	pushNotifications: { removeToken: async () => null },
}));

// Wednesday 2026-10-21, noon UTC.
const MID_OCT = Date.UTC(2026, 9, 21, 12);
const NOV_2 = Date.UTC(2026, 10, 2, 12);
const ADMIN = 9;
const DAY = 24 * 60 * 60 * 1000;
const MINUTE = 60 * 1000;

beforeEach(() => {
	plus.on = false;
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(MID_OCT);
});

afterEach(() => {
	vi.useRealTimers();
});

const admin = (user: SeededUser) => asAdmin(ADMIN, user.root);

let events = 0;
/** One memory call, recorded the way a call site records it. */
const record = (user: SeededUser, event: Partial<MemoryCostEvent> = {}) => {
	events += 1;
	return user.root.mutation(internal.memory.costLedger.record, {
		eventKey: `msg_${events}`,
		feature: "memory_profile",
		model: "claude-sonnet-5-5",
		profileId: user.profileId,
		usage: { inputTokens: 1000, outputTokens: 200 },
		...event,
	});
};

const userCost = (user: SeededUser, lookup: string = user.profileId) =>
	admin(user).query(api.admin.memoryCost.userMemoryCost, {
		lookup,
		now: Date.now(),
	});

describe("one user's memory cost per month", () => {
	it("prices each call in nanodollars, tagged with tier, feature and model", async () => {
		const user = await asNewUser();
		await record(user); // Sonnet 1,000 in + 200 out = $0.004
		await record(user, {
			feature: "episode",
			model: "text-embedding-3-small",
			usage: { inputTokens: 500 }, // $0.00001
		});

		const cost = await userCost(user);

		expect(cost?.months).toEqual([
			{
				calls: 2,
				costNanos: 4_010_000,
				inputTokens: 1500,
				month: "2026-10",
				outputTokens: 200,
				rows: [
					{
						calls: 1,
						costNanos: 10_000,
						feature: "episode",
						inputTokens: 500,
						model: "text-embedding-3-small",
						outputTokens: 0,
						tier: "free",
					},
					{
						calls: 1,
						costNanos: 4_000_000,
						feature: "memory_profile",
						inputTokens: 1000,
						model: "claude-sonnet-5-5",
						outputTokens: 200,
						tier: "free",
					},
				],
			},
		]);
	});

	it("counts an event sent twice once", async () => {
		const user = await asNewUser();
		await record(user, { eventKey: "msg_retried" });
		await record(user, { eventKey: "msg_retried" });

		const cost = await userCost(user);

		expect(cost?.months[0]).toMatchObject({ calls: 1, costNanos: 4_000_000 });
	});

	it("tags each call with the tier the person had at the time, per UTC month", async () => {
		const user = await asNewUser();
		await record(user);
		plus.on = true;
		vi.setSystemTime(NOV_2);
		await record(user);

		const cost = await userCost(user);

		expect(
			cost?.months.map((m) => [m.month, m.rows.map((r) => r.tier)])
		).toEqual([
			["2026-11", ["plus"]],
			["2026-10", ["free"]],
		]);
	});

	it("finds the user by Clerk user id too, and no one for an unknown id", async () => {
		const user = await asNewUser();
		await record(user);

		expect((await userCost(user, "user_test_1"))?.profileId).toBe(
			user.profileId
		);
		expect(await userCost(user, "user_nobody")).toBeNull();
	});

	it("counts a model with no price by its tokens, at no cost", async () => {
		const user = await asNewUser();
		await record(user, { model: "gpt-imaginary" });

		const cost = await userCost(user);

		expect(cost?.months[0]?.rows[0]).toMatchObject({
			calls: 1,
			costNanos: 0,
			inputTokens: 1000,
		});
	});
});

const totals = (user: SeededUser) =>
	admin(user).query(api.admin.memoryCost.memoryCostByTierAndFeature, {
		now: Date.now(),
	});

describe("everyone's memory cost by tier and feature", () => {
	it("sums every user's calls per month, tier, feature and model", async () => {
		const free = await asNewUser();
		await record(free);
		await record(free, {
			feature: "recall",
			model: "text-embedding-3-small",
			usage: { inputTokens: 50 },
		});
		plus.on = true;
		const member = await asNewUser(2, free.root);
		await record(member);
		await record(member);

		expect(await totals(free)).toEqual([
			{
				calls: 1,
				costNanos: 4_000_000,
				feature: "memory_profile",
				inputTokens: 1000,
				model: "claude-sonnet-5-5",
				month: "2026-10",
				outputTokens: 200,
				tier: "free",
			},
			{
				calls: 1,
				costNanos: 1000,
				feature: "recall",
				inputTokens: 50,
				model: "text-embedding-3-small",
				month: "2026-10",
				outputTokens: 0,
				tier: "free",
			},
			{
				calls: 2,
				costNanos: 8_000_000,
				feature: "memory_profile",
				inputTokens: 2000,
				model: "claude-sonnet-5-5",
				month: "2026-10",
				outputTokens: 400,
				tier: "plus",
			},
		]);
	});
});

/** The user's rows in the request log and the monthly rollup. */
const ledgerRows = (user: SeededUser) =>
	user.root.run(async (ctx) => ({
		events: (
			await ctx.db
				.query("memory_cost_events")
				.withIndex("by_emotionalProfileId", (q) =>
					q.eq("emotionalProfileId", user.profileId)
				)
				.collect()
		).length,
		months: (
			await ctx.db
				.query("memory_cost_months")
				.withIndex(
					"by_emotionalProfileId_and_month_and_tier_and_feature_and_model",
					(q) => q.eq("emotionalProfileId", user.profileId)
				)
				.collect()
		).length,
	}));

describe("retention", () => {
	it("the request log goes after 90 days and the monthly rollups stay", async () => {
		const user = await asNewUser();
		await record(user);
		vi.setSystemTime(MID_OCT + 89 * DAY);
		await record(user);

		vi.setSystemTime(MID_OCT + 91 * DAY);
		await user.root.mutation(internal.memory.costLedger.sweepRequestLog, {});

		expect(await ledgerRows(user)).toEqual({ events: 1, months: 2 });
		const cost = await userCost(user);
		expect(cost?.months.map((m) => [m.month, m.calls])).toEqual([
			["2027-01", 1],
			["2026-10", 1],
		]);
		expect(await totals(user)).toHaveLength(2);
	});
});

describe("erasure", () => {
	it("a data wipe erases the user's ledger and leaves everyone's totals", async () => {
		const user = await asNewUser();
		const other = await asNewUser(2, user.root);
		await record(user);
		await record(other);

		await user.root.mutation(internal.jobs.dataWipe.wipe, {
			emotionalProfileId: user.profileId,
		});

		expect(await ledgerRows(user)).toEqual({ events: 0, months: 0 });
		expect((await userCost(user))?.months).toEqual([]);
		expect((await userCost(other))?.months).toHaveLength(1);
		expect(await totals(user)).toMatchObject([{ calls: 2 }]);
	});

	it("account deletion erases the user's ledger", async () => {
		const user = await asNewUser();
		await record(user);
		await user.root.run((ctx) =>
			ctx.db.patch("users", user.userId, { accountStatus: "purging" })
		);

		await user.root.mutation(internal.jobs.accountDeletion.purgeUser, {
			userId: user.userId,
		});

		expect(await ledgerRows(user)).toEqual({ events: 0, months: 0 });
		expect(await totals(user)).toMatchObject([{ calls: 1 }]);

		// A call still running when the profile went reports to no one.
		await record(user);
		expect(await totals(user)).toMatchObject([{ calls: 1 }]);
	});
});

/** A data wipe asked for now (as `requestDataWipe` marks it) and run to the end. */
const wipeNow = async (user: SeededUser) => {
	await user.root.run((ctx) =>
		ctx.db.patch("emotional_profiles", user.profileId, {
			dataWipeInProgress: true,
			erasedAt: Date.now(),
		})
	);
	await user.root.mutation(internal.jobs.dataWipe.wipe, {
		emotionalProfileId: user.profileId,
	});
};

describe("a call that reports after a wipe", () => {
	it("started before it, counts in everyone's totals only; started after, counts for the user", async () => {
		const user = await asNewUser();
		const wipedAt = Date.now();
		await wipeNow(user);
		vi.setSystemTime(wipedAt + 30_000);

		await record(user, { startedAt: wipedAt - 5000 });

		expect(await ledgerRows(user)).toEqual({ events: 0, months: 0 });
		expect(await totals(user)).toMatchObject([{ calls: 1 }]);

		await record(user, { startedAt: wipedAt + 10_000 });

		expect(await ledgerRows(user)).toEqual({ events: 1, months: 1 });
		expect((await userCost(user))?.months).toMatchObject([{ calls: 1 }]);
		expect(await totals(user)).toMatchObject([{ calls: 2 }]);
	});

	it("started in the same millisecond as the wipe was asked for, counts in everyone's totals only", async () => {
		const user = await asNewUser();
		const wipedAt = Date.now();
		await wipeNow(user);
		vi.setSystemTime(wipedAt + 30_000);

		await record(user, { startedAt: wipedAt });

		expect(await ledgerRows(user)).toEqual({ events: 0, months: 0 });
		expect(await totals(user)).toMatchObject([{ calls: 1 }]);
	});

	it("with no start time, counts for the user once no action from before the wipe can still be running", async () => {
		const user = await asNewUser();
		const wipedAt = Date.now();
		await wipeNow(user);

		vi.setSystemTime(wipedAt + 9 * MINUTE);
		await record(user);
		expect(await ledgerRows(user)).toEqual({ events: 0, months: 0 });

		vi.setSystemTime(wipedAt + 11 * MINUTE);
		await record(user);
		expect(await ledgerRows(user)).toEqual({ events: 1, months: 1 });
		expect(await totals(user)).toMatchObject([{ calls: 2 }]);
	});

	it("while the wipe still runs, counts in everyone's totals only", async () => {
		const user = await asNewUser();
		await user.root.run((ctx) =>
			ctx.db.patch("emotional_profiles", user.profileId, {
				dataWipeInProgress: true,
				erasedAt: Date.now() - DAY,
			})
		);

		await record(user, { startedAt: Date.now() });

		expect(await ledgerRows(user)).toEqual({ events: 0, months: 0 });
		expect(await totals(user)).toMatchObject([{ calls: 1 }]);
	});
});
