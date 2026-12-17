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

	it("opens only from the lock screen, never while the setting loads or the app is open", () => {
		for (const s of ["loading", "off", "unlocked"] as const) {
			expect(
				run(
					{ backFromHelp: false, readingHelp: false, status: s },
					{ type: "need-help" }
				)
			).toEqual({ backFromHelp: false, readingHelp: false, status: s });
		}
	});

	it("stays open when the status comes again as locked", () => {
		const reading = run(LOCKED, { type: "need-help" }, status("locked"));
		expect(reading.readingHelp).toBe(true);
	});

	it("closes when the lock lifts, so the next lock opens on the lock screen", () => {
		const next = run(
			LOCKED,
			{ type: "need-help" },
			status("unlocked"),
			status("locked")
		);
		expect(next).toEqual(LOCKED);
	});

	it("closes on a sign-out while locked, so the next account's lock opens on the lock screen", () => {
		const next = run(
			LOCKED,
			{ type: "need-help" },
			status("loading"),
			status("locked")
		);
		expect(next).toEqual(LOCKED);
	});

	it("a screen reader lands back on Need help now after help, not on a lock that first shows", () => {
		expect(LOCKED.backFromHelp).toBe(false);
		const back = run(LOCKED, { type: "need-help" }, { type: "close-help" });
		expect(back).toEqual({ ...LOCKED, backFromHelp: true });
	});

	it("goes back to Need help now only from the help it just closed", () => {
		const back = run(LOCKED, { type: "need-help" }, { type: "close-help" });
		expect(run(back, { type: "need-help" }).backFromHelp).toBe(false);
		expect(run(back, status("unlocked"), status("locked"))).toEqual(LOCKED);
	});

	it("closing on the lock screen leaves the lock screen (Android back does nothing there)", () => {
		expect(run(LOCKED, { type: "close-help" })).toEqual(LOCKED);
	});
});
