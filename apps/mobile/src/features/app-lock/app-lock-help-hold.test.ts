import { describe, expect, it } from "vitest";
import { appLockStep, initialAppLock } from "./app-lock-model";
import type { AppLockEvent, AppLockState } from "./app-lock-types";
import { appLockView } from "./app-lock-view";

/**
 * Crisis help open on the lock holds the automatic prompt: someone reading crisis lines,
 * or back from calling one, isn't met by Face ID over them (#1139, the owner's call).
 */
const MINUTE = 60_000;
const ON: AppLockEvent = {
	enabled: true,
	timeoutMs: MINUTE,
	type: "setting-loaded",
};
const OPEN: AppLockEvent = { open: true, type: "help" };
const at = (
	state: "active" | "inactive" | "background",
	time: number
): AppLockEvent => ({ at: time, state, steady: time, type: "app-state" });
const run = (start: AppLockState, ...events: AppLockEvent[]) =>
	events.reduce(appLockStep, start);

/** Locked, its one automatic prompt cancelled: the lock screen with Unlock. */
function lockScreen(): AppLockState {
	const asking = run(initialAppLock(true), ON, at("active", 0));
	const prompting = appLockStep(asking, {
		purpose: "unlock",
		type: "unlock-started",
	});
	return appLockStep(prompting, {
		at: 0,
		generation: prompting.generation,
		result: "cancelled",
		steady: 0,
		type: "unlock-result",
	});
}

describe("crisis help open on the lock", () => {
	it("holds the prompt on a return, so help stays in front", () => {
		const back = run(
			lockScreen(),
			OPEN,
			at("background", 10),
			at("active", 20)
		);
		expect(appLockView(back)).toMatchObject({
			covered: true,
			prompt: null,
			status: "locked",
			unlocking: false,
		});
	});
});
