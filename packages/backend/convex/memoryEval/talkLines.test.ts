// @vitest-environment edge-runtime
/**
 * The eval's Talk reader hears a recall as a real Talk's next turn does
 * (`talk/remember.ts`, `storeRecall`), what they set right since included
 * (#1082): a correction question is scored on what the companion is told.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import { seedSession } from "../test/fixtures.helpers";
import { asNewUser } from "../test/harness.helpers";
import { aggregatesMock } from "../test/mocks.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(Date.UTC(2026, 11, 10, 12));
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

describe("the memory eval's Talk reader", () => {
	it("hears what they set right since about a recalled moment", async () => {
		vi.stubEnv("MEMORY_EVAL_ENABLED", "1");
		const user = await asNewUser();
		const past = await seedSession(user.root, user.profileId);

		const lines = await user.root.query(
			internal.memoryEval.run.recallLinesFor,
			{
				matches: [
					{
						corrected: ["Their manager is Honora."],
						key: past,
						score: 0.9,
						text: "Met my new manager today, Perpetua.",
						weak: false,
					},
				],
				now: Date.now(),
			}
		);

		expect(lines).toHaveLength(1);
		expect(lines[0]).toContain("Met my new manager today, Perpetua.");
		expect(lines[0]).toContain("Their manager is Honora.");
	});
});
