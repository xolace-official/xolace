// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { classificationArgs, runEvaluations } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	noopJob,
	posthogMock,
	revenuecatMock,
} from "../test/mocks.helpers";
import { must } from "../test/must.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../revenuecat", () => revenuecatMock(false));
vi.mock("../jobs/profileStats", () => ({ updateAfterSession: noopJob() }));
vi.mock("../ai/reflectionAgent/trigger", () => ({
	onSessionComplete: noopJob(),
}));
vi.mock("../ai/paths/generate", () => ({ run: noopJob() }));

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 9, 8, 12);

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

interface Seed {
	daysAgo: number;
	intensity: number;
	session?: Partial<Doc<"sessions">>;
	tags?: string[];
}

async function seed(
	user: SeededUser,
	seeds: Seed[]
): Promise<Id<"sessions">[]> {
	return await user.root.run(async (ctx) => {
		const ids: Id<"sessions">[] = [];
		for (const s of seeds) {
			const at = NOW - s.daysAgo * DAY;
			const sessionId = await ctx.db.insert("sessions", {
				confirmationState: "confirmed",
				createdAt: at,
				emotionalProfileId: user.profileId,
				entryType: "open_prompt",
				kept: true,
				state: "completed",
				updatedAt: at,
				...s.session,
			});
			await ctx.db.insert("emotional_metadata", {
				...classificationArgs({
					emotionalProfileId: user.profileId,
					sessionId,
				}),
				createdAt: at,
				intensity: s.intensity,
				thematicTags: s.tags ?? ["work"],
			});
			ids.push(sessionId);
		}
		return ids;
	});
}

const usual = (from = 120, tags?: string[], intensity = 4): Seed[] =>
	Array.from({ length: 50 }, (_, i) => ({
		daysAgo: from - i * 2,
		intensity,
		tags,
	}));

const heavy = (days: number, endDaysAgo = 1.5, tags?: string[]): Seed[] =>
	Array.from({ length: days }, (_, i) => ({
		daysAgo: endDaysAgo + i,
		intensity: 10,
		tags,
	}));

const tonight = (o: Partial<Seed> = {}): Seed => ({
	daysAgo: 0.05,
	intensity: 10,
	...o,
	session: { state: "confirmed", ...o.session },
});

const rows = (user: SeededUser) =>
	user.root.run((ctx) =>
		ctx.db
			.query("compounding_stretches")
			.withIndex("by_emotionalProfileId_and_endedAt", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.collect()
	);

const insertRow = (
	user: SeededUser,
	row: Partial<Doc<"compounding_stretches">>
) =>
	user.root.run((ctx) =>
		ctx.db.insert("compounding_stretches", {
			anchorBaseline: 67,
			domain: "work",
			emotionalProfileId: user.profileId,
			startedAt: NOW - 10 * DAY,
			...row,
		})
	);

async function exit(user: SeededUser, sessionId: Id<"sessions">) {
	await user.t.mutation(api.sessions.completeSession, { sessionId });
	await runEvaluations(user.root);
}

describe("evaluateCompounding at session completion", () => {
	it("counts a crisis session and leaves its safeguard state alone (7)", async () => {
		const user = await asNewUser();
		const ids = await seed(user, [
			...usual(),
			...heavy(7),
			tonight({ session: { safeguardLevel: "crisis" } }),
		]);
		await exit(user, must(ids.at(-1), "the last seeded session"));

		expect(await rows(user)).toHaveLength(1);
		const session = await user.root.run((ctx) =>
			ctx.db.get("sessions", must(ids.at(-1), "the last seeded session"))
		);
		expect(session?.safeguardLevel).toBe("crisis");
	});
});

describe("retention, wipe and account deletion (6)", () => {
	it("retention drops closed stretches past cutoff and never an open one", async () => {
		const user = await asNewUser();
		await user.root.run(async (ctx) => {
			const prefs = await ctx.db
				.query("preferences")
				.withIndex("by_profile", (q) =>
					q.eq("emotionalProfileId", user.profileId)
				)
				.unique();
			await ctx.db.patch("preferences", must(prefs, "preferences")._id, {
				dataRetentionPreference: "6_months",
			});
		});
		await insertRow(user, {
			domain: "work",
			endedAt: NOW - 200 * DAY,
			startedAt: NOW - 300 * DAY,
		});
		await insertRow(user, { domain: "family", startedAt: NOW - 300 * DAY });
		await insertRow(user, {
			domain: "self",
			endedAt: NOW - 10 * DAY,
			startedAt: NOW - 40 * DAY,
		});

		await user.root.mutation(internal.jobs.dataRetention.enforce, {
			tier: "6_months",
		});
		expect((await rows(user)).map((r) => r.domain).sort()).toEqual([
			"family",
			"self",
		]);
	});

	it("a wipe drops every row", async () => {
		const user = await asNewUser();
		await insertRow(user, {});
		await insertRow(user, { domain: "family", endedAt: NOW - DAY });
		await user.root.mutation(internal.jobs.dataWipe.wipe, {
			emotionalProfileId: user.profileId,
		});
		expect(await rows(user)).toEqual([]);
	});

	it("account deletion drops every row", async () => {
		const user = await asNewUser();
		await insertRow(user, {});
		await insertRow(user, { domain: "family", endedAt: NOW - DAY });
		const { drainStretches } = await import("../jobs/accountDeletionSteps");
		await user.root.run((ctx) => drainStretches(ctx, user.profileId));
		expect(await rows(user)).toEqual([]);
	});
});
