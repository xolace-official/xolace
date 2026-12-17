// @vitest-environment edge-runtime
/**
 * #1086: an admin plans, starts, pauses and resumes the memory backfill for
 * one user or a cohort, optionally over their full history. What can go
 * wrong: a non-admin gets in; a step leaves no audit row; a plan spends
 * before anyone has seen its size and cost.
 */
import batchWorkerTest from "@convex-dev/batch-worker/test";
import workpoolTest from "@convex-dev/workpool/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { seedMetadata, seedSession } from "../test/fixtures.helpers";
import {
	asAdmin,
	asNewUser,
	asUser,
	makeIdentity,
	type SeededUser,
} from "../test/harness.helpers";
import {
	aggregatesMock,
	type FakeRagEntry,
	posthogMock,
	ragFake,
	revenuecatMock,
} from "../test/mocks.helpers";

const FORBIDDEN = /forbidden|Admin role required/;

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
vi.mock("../rag", () => ragFake(store));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../revenuecat", () => revenuecatMock(false));

/** The model: no items, every call counted. */
const model = vi.hoisted(() => ({ calls: 0 }));
vi.mock("../ai/providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../ai/providers/anthropic")>()),
	getAnthropicClient: () => ({
		messages: {
			create: () => {
				model.calls += 1;
				return Promise.resolve({
					content: [{ text: '{"items":[],"lines":[]}', type: "text" }],
					id: `msg_${model.calls}`,
					usage: { input_tokens: 1000, output_tokens: 100 },
				});
			},
		},
	}),
}));

const DAY = 24 * 60 * 60 * 1000;
const ADMIN = 9;
const clerkIdOf = (n: number) => makeIdentity(n).subject;

let user: SeededUser;

beforeEach(async () => {
	vi.useFakeTimers();
	vi.setSystemTime(Date.UTC(2026, 11, 12, 12));
	store.clear();
	model.calls = 0;
	user = await asNewUser();
	batchWorkerTest.register(user.root);
	workpoolTest.register(user.root, "memoryWork");
});

afterEach(() => {
	vi.useRealTimers();
});

const admin = () => asAdmin(ADMIN, user.root);
const settle = () => user.root.finishAllScheduledFunctions(vi.runAllTimers);

/** A mirrored session of theirs `daysAgo`. */
async function past(daysAgo: number): Promise<void> {
	const at = Date.now() - daysAgo * DAY;
	const sessionId = await seedSession(user.root, user.profileId, {
		createdAt: at,
		mirrorText: "That sounds like a lot.",
		rawInput: "Work was loud again.",
		state: "completed",
		updatedAt: at,
	});
	await seedMetadata(user.root, sessionId, user.profileId);
}

const auditRows = () =>
	user.root.run((ctx) => ctx.db.query("admin_audit_log").collect());

describe("the admin memory backfill: who may run it", () => {
	it("rejects anyone without the admin role, and plans nothing", async () => {
		await expect(
			asUser(2, user.root).mutation(api.admin.memoryBackfill.planBackfill, {
				clerkUserIds: [clerkIdOf(1)],
			})
		).rejects.toThrow(FORBIDDEN);
		await expect(
			user.t.query(api.admin.memoryBackfill.recentBackfills, {})
		).rejects.toThrow(FORBIDDEN);

		const runs = await user.root.run((ctx) =>
			ctx.db.query("memory_backfills").collect()
		);
		expect(runs).toEqual([]);
		expect(await auditRows()).toEqual([]);
	});
});

describe("the admin memory backfill: a cohort's full history", () => {
	it("shows its size and cost before it spends, then runs it, each step audited", async () => {
		await past(400);
		await past(10);

		const planned = await admin().mutation(
			api.admin.memoryBackfill.planBackfill,
			{ clerkUserIds: [clerkIdOf(1), "user_nobody"], fullHistory: true }
		);
		expect(planned.unknown).toEqual(["user_nobody"]);
		await settle();

		const backfillId = planned.backfillId as Id<"memory_backfills">;
		const before = await admin().query(api.admin.memoryBackfill.backfill, {
			backfillId,
		});
		expect(before).toMatchObject({
			calls: 1,
			requestedBy: clerkIdOf(ADMIN),
			scope: "users",
			sessions: 2,
			state: "ready",
			users: 1,
		});
		expect(before?.estimate.dollars).toBeGreaterThan(0);
		expect(model.calls).toBe(0);

		await admin().mutation(api.admin.memoryBackfill.startBackfill, {
			backfillId,
		});
		await settle();

		expect(model.calls).toBeGreaterThan(0);
		expect(
			await admin().query(api.admin.memoryBackfill.recentBackfills, {})
		).toMatchObject([{ backfillId, sessionsDone: 2, state: "done" }]);
		expect(
			(await auditRows()).map((r) => ({
				action: r.action,
				admin: r.adminClerkUserId,
				backfillId: r.backfillId,
				target: r.targetClerkUserId,
			}))
		).toEqual([
			{
				action: "memory_backfill_planned",
				admin: clerkIdOf(ADMIN),
				backfillId,
				target: clerkIdOf(1),
			},
			{
				action: "memory_backfill_started",
				admin: clerkIdOf(ADMIN),
				backfillId,
				target: undefined,
			},
		]);
	});

	it("pauses and resumes a run, each audited", async () => {
		await past(10);
		const { backfillId } = await admin().mutation(
			api.admin.memoryBackfill.planBackfill,
			{}
		);
		await settle();
		await admin().mutation(api.admin.memoryBackfill.startBackfill, {
			backfillId,
		});
		await admin().mutation(api.admin.memoryBackfill.pauseBackfill, {
			backfillId,
		});
		await settle();
		expect(
			await admin().query(api.admin.memoryBackfill.backfill, { backfillId })
		).toMatchObject({ state: "paused" });

		await admin().mutation(api.admin.memoryBackfill.resumeBackfill, {
			backfillId,
		});
		await settle();

		expect(
			await admin().query(api.admin.memoryBackfill.backfill, { backfillId })
		).toMatchObject({ sessionsDone: 1, state: "done" });
		expect((await auditRows()).map((r) => r.action)).toEqual([
			"memory_backfill_planned",
			"memory_backfill_started",
			"memory_backfill_paused",
			"memory_backfill_resumed",
		]);
	});
});
