import { describe, expect, it } from "vitest";
import type { AppLockStatus } from "./app-lock-types";
import { type LockHelp, lockHelpStep } from "./lock-help";

const LOCKED: LockHelp = {
	backFromHelp: false,
	readingHelp: false,
	status: "locked",
};

const run = (
	start: LockHelp,
	...events: Parameters<typeof lockHelpStep>[1][]
) => events.reduce(lockHelpStep, start);

const status = (next: AppLockStatus) =>
	({ status: next, type: "status" }) as const;

describe("crisis help from the lock screen", () => {
	it("Need help now swaps the lock screen for help, and closing it swaps it back", () => {
		const reading = run(LOCKED, { type: "need-help" });
		expect(reading.readingHelp).toBe(true);
		expect(run(reading, { type: "close-help" }).readingHelp).toBe(false);
	});

	it("stays open when the status comes again as locked", () => {
		const reading = run(LOCKED, { type: "need-help" }, status("locked"));
		expect(reading.readingHelp).toBe(true);
	});
});
