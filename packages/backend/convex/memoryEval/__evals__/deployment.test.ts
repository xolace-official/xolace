import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Target } from "../../../scripts/target";
import { finish, pool, resumable } from "./deployment.eval";

const STILL_ON_REMOVE_HINT =
	/still be on.*npx convex env remove MEMORY_EVAL_ENABLED/s;
const COMMIT_MISMATCH = /saved at abc1234, not def5678/;
const PERSONA_COUNT_MISMATCH = /covers 30 personas, not 3/;
const NOTHING_TO_RESUME = /nothing to resume/;

const tick = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("memory eval persona pool (#1074)", () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("keeps each result at its item's index", async () => {
		const out = pool([30, 0, 10, 0], 2, async (ms) => {
			await tick(ms);
			return ms * 2;
		});
		await vi.runAllTimersAsync();
		expect(await out).toEqual([60, 0, 20, 0]);
	});

	it("stops taking items on the first failure and waits for the lanes in flight", async () => {
		const started: number[] = [];
		let inFlightDone = false;
		const run = pool([0, 1, 2, 3, 4], 2, async (i) => {
			started.push(i);
			if (i === 0) {
				throw new Error("persona 0 failed");
			}
			await tick(20);
			if (i === 1) {
				inFlightDone = true;
			}
			return i;
		});
		const failed = expect(run).rejects.toThrow("persona 0 failed");
		await vi.runAllTimersAsync();
		await failed;
		expect(inFlightDone).toBe(true);
		expect(started).toEqual([0, 1]);
	});
});

describe("switching the memory eval off (#1074)", () => {
	const target: Target = {
		convexArgs: ["--url", "http://127.0.0.1:3210"],
		label: "local:test",
		pushFunctions: true,
	};
	const cli = (answers: Record<string, () => string>) => (args: string[]) => {
		const answer = answers[args[1] ?? ""];
		if (!answer) {
			throw new Error(`unexpected convex ${args.join(" ")}`);
		}
		return answer();
	};
	const refuse = () => {
		throw new Error("network down");
	};

	it("is done once the switch is removed", () => {
		expect(() => finish(target, cli({ remove: () => "" }))).not.toThrow();
	});

	it("accepts a switch that is already gone", () => {
		expect(() =>
			finish(target, cli({ get: () => "", remove: refuse }))
		).not.toThrow();
	});

	it("says how to switch it off by hand when it is still on", () => {
		expect(() =>
			finish(target, cli({ get: () => "1\n", remove: refuse }))
		).toThrow(
			"npx convex env remove MEMORY_EVAL_ENABLED --url http://127.0.0.1:3210"
		);
		expect(() => finish(target, cli({ get: refuse, remove: refuse }))).toThrow(
			STILL_ON_REMOVE_HINT
		);
	});
});

describe("resuming a memory eval recording (#1074)", () => {
	const saved = {
		commit: "abc1234",
		personas: 30,
		runs: [{ personas: ["p01"], run: "r1" }],
	};

	it("carries on from runs saved at this commit, over the same personas", () => {
		expect(
			resumable(saved, { commit: "abc1234", personas: 30, runs: 3 })
		).toEqual(saved.runs);
	});

	it("refuses runs from another commit, another persona set, or already complete", () => {
		expect(() =>
			resumable(saved, { commit: "def5678", personas: 30, runs: 3 })
		).toThrow(COMMIT_MISMATCH);
		expect(() =>
			resumable(saved, { commit: "abc1234", personas: 3, runs: 3 })
		).toThrow(PERSONA_COUNT_MISMATCH);
		expect(() =>
			resumable(saved, { commit: "abc1234", personas: 30, runs: 1 })
		).toThrow(NOTHING_TO_RESUME);
	});
});
