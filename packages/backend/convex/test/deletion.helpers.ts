import { vi } from "vitest";
import { internal } from "../_generated/api";
import type { SeededUser } from "./harness.helpers";

/** Marks these accounts deleted, and starts what the cron does with one. `settle` does the rest. */
export async function beginDeleting(...gone: SeededUser[]) {
	const [{ root }] = gone;
	// The fake clock doesn't wait for a job's module to load, and a test's mocks come first.
	await import("../jobs/accountDeletion");
	await import("../xolacers/accountDeletion");
	await root.run(async (ctx) => {
		for (const { userId } of gone) {
			await ctx.db.patch("users", userId, { accountStatus: "deleted" });
		}
	});
	await root.mutation(internal.jobs.accountDeletion.purge, {});
}

/** Runs all that is due now and what that sets off, on a clock that is all fake. */
export const settle = async () => {
	await vi.advanceTimersByTimeAsync(1000);
};

/** Deletes these accounts at once, with all that goes with them. Fakes the whole clock. */
export async function deleteAccounts(...gone: SeededUser[]) {
	vi.useFakeTimers({ now: Date.now() });
	await beginDeleting(...gone);
	await settle();
	const [{ root }] = gone;
	for (const { userId } of gone) {
		if (await root.run((ctx) => ctx.db.get("users", userId))) {
			// A job that throws is only logged.
			throw new Error("The account is still there");
		}
	}
}
