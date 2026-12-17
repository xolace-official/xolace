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
const CLOSE: AppLockEvent = { open: false, type: "help" };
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

	it("closes onto the lock screen with Unlock, not a prompt: the lock's one is spent", () => {
		const back = run(
			lockScreen(),
			OPEN,
			at("background", 10),
			at("active", 20)
		);
		const closed = appLockStep(back, CLOSE);
		expect(appLockView(closed)).toMatchObject({
			prompt: null,
			status: "locked",
			unlocking: false,
		});
		expect(appLockView(appLockStep(closed, { type: "unlock" })).prompt).toBe(
			"unlock"
		);
	});

	it("prompts as usual on a return once help is closed", () => {
		const back = run(
			lockScreen(),
			OPEN,
			CLOSE,
			at("background", 10),
			at("active", 20)
		);
		expect(appLockView(back).prompt).toBe("unlock");
	});

	it("doesn't outlive its lock: the next lock prompts", () => {
		// Help can't be open as the lock lifts (no Unlock inside it); if a flag were left
		// over anyway, the next lock must still prompt.
		const leftOver: AppLockState = {
			...run(lockScreen(), OPEN),
			status: "unlocked",
		};
		const relocked = run(
			leftOver,
			at("background", 100),
			at("active", 100 + MINUTE)
		);
		expect(appLockView(relocked).prompt).toBe("unlock");
	});

	it("never holds the prompt that turns the lock off", () => {
		const leftOver: AppLockState = {
			...run(lockScreen(), OPEN),
			status: "unlocked",
		};
		const disabling = appLockStep(leftOver, {
			phoneCanConfirm: true,
			type: "disable",
		});
		expect(appLockView(disabling).prompt).toBe("disable");
	});

	it("is ignored unless the app is locked", () => {
		const open = run(initialAppLock(true, { signedInNow: true }), ON, OPEN);
		expect(open.helpOpen).toBe(false);
	});
});
