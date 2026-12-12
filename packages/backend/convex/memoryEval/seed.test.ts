// @vitest-environment edge-runtime
/**
 * The memory eval's functions deploy everywhere, prod included (#1074). The
 * env switch is all that keeps them from writing there: off unless set, and
 * when on, they touch only eval people.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import { asNewUser, asUnauthed } from "../test/harness.helpers";
import { aggregatesMock } from "../test/mocks.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());

const session = {
	daysAgo: 3,
	emotion: "anxiety",
	entryType: "open_prompt" as const,
	intensity: 5,
	key: "s1",
	mirror: "That sounds like a lot.",
	text: "Work is piling up again.",
	themes: ["work"],
	words: ["piling up"],
};

const seed = (t: ReturnType<typeof asUnauthed>, run: string) =>
	t.mutation(internal.memoryEval.seed.seedPersona, {
		now: Date.now(),
		personaId: "p01",
		run,
		sessions: [session],
	});

afterEach(() => {
	vi.unstubAllEnvs();
});

describe("memory eval switch (#1074)", () => {
	it("refuses to seed, retire or read unless MEMORY_EVAL_ENABLED=1", async () => {
		const t = asUnauthed();
		await expect(seed(t, "r1")).rejects.toThrow(/memory eval is off/);
		await expect(
			t.mutation(internal.memoryEval.seed.retireEarlierRuns, { run: "r1" })
		).rejects.toThrow(/memory eval is off/);

		vi.stubEnv("MEMORY_EVAL_ENABLED", "1");
		const { profileId } = await seed(t, "r1");
		vi.stubEnv("MEMORY_EVAL_ENABLED", "");
		await expect(
			t.query(internal.memoryEval.run.talkPreloadFor, {
				now: Date.now(),
				profileId,
			})
		).rejects.toThrow(/memory eval is off/);
	});

	it("retires only earlier runs' eval people, never anyone else", async () => {
		const t = asUnauthed();
		const real = await asNewUser(1, t);
		vi.stubEnv("MEMORY_EVAL_ENABLED", "1");
		await seed(t, "r1");
		await seed(t, "r2");

		expect(
			await t.mutation(internal.memoryEval.seed.retireEarlierRuns, {
				run: "r2",
			})
		).toBe(1);

		const statuses = await t.run(async (ctx) =>
			Object.fromEntries(
				(await ctx.db.query("users").collect()).map((u) => [
					u._id === real.userId ? "real" : u.tokenIdentifier,
					u.accountStatus,
				])
			)
		);
		expect(statuses).toEqual({
			"memory-eval|r1:p01": "deleted",
			"memory-eval|r2:p01": "active",
			real: "active",
		});
	});
});
