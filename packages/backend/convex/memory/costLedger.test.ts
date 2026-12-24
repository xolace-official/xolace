// @vitest-environment edge-runtime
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
vi.mock("../lib/pushNotifications", async (orig) => ({
	...(await orig<typeof import("../lib/pushNotifications")>()),
	profilePushDevices: async () => [],
	pushNotifications: { removeToken: async () => null },
}));

const MID_OCT = Date.UTC(2026, 9, 21, 12);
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

const totals = (user: SeededUser) =>
	admin(user).query(api.admin.memoryCost.memoryCostByTierAndFeature, {
		now: Date.now(),
	});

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

		await record(user);
		expect(await totals(user)).toMatchObject([{ calls: 1 }]);
	});
});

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
