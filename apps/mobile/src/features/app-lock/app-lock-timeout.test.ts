/**
 * The timeout the user picks (#1138): each choice's boundary, "Immediately", changing it,
 * and "Immediately" where the prompt's passcode screen leaves the app (Android 9–10).
 */
import { describe, expect, it } from "vitest";
import { appLockStep, initialAppLock } from "./app-lock-model";
import { LOCK_TIMEOUTS } from "./app-lock-setting";
import type { AppLockEvent, AppLockState } from "./app-lock-types";
import { appLockView } from "./app-lock-view";

const MINUTE = 60_000;

const run = (events: readonly AppLockEvent[], start: AppLockState) =>
	events.reduce(appLockStep, start);

const on = (timeoutMs: number): AppLockEvent => ({
	enabled: true,
	timeoutMs,
	type: "setting-loaded",
});
const at = (
	state: "active" | "inactive" | "background",
	time: number
): AppLockEvent => ({ at: time, state, type: "app-state" });
const pick = (timeoutMs: number): AppLockEvent => ({
	timeoutMs,
	type: "pick-timeout",
});
const DISABLE: AppLockEvent = { phoneCanConfirm: true, type: "disable" };

function startPrompt(state: AppLockState): AppLockState {
	const prompt = appLockView(state).prompt;
	if (!prompt) {
		throw new Error("no prompt was asked for");
	}
	return appLockStep(state, { purpose: prompt, type: "unlock-started" });
}

const result = (
	state: AppLockState,
	outcome: "success" | "cancelled" | "failed"
) =>
	appLockStep(state, {
		generation: state.unlocking?.generation ?? -1,
		result: outcome,
		type: "unlock-result",
	});

/** Locked on this timeout, prompted once and unlocked. */
const unlocked = (timeoutMs: number, start = initialAppLock(true)) =>
	result(startPrompt(run([on(timeoutMs), at("active", 0)], start)), "success");

const awayFor = (state: AppLockState, ms: number) =>
	run([at("background", 1000), at("active", 1000 + ms)], state);

describe("each timeout", () => {
	for (const { id, ms } of LOCK_TIMEOUTS.filter((t) => t.ms > 0)) {
		it(`${id}: stays unlocked just under it, locks at it`, () => {
			expect(appLockView(awayFor(unlocked(ms), ms - 1)).status).toBe(
				"unlocked"
			);
			expect(appLockView(awayFor(unlocked(ms), ms))).toMatchObject({
				covered: true,
				prompt: "unlock",
				status: "locked",
			});
		});
	}
});

describe("Immediately", () => {
	it("locks on a return from the background, however short", () => {
		expect(appLockView(awayFor(unlocked(0), 0)).status).toBe("locked");
	});

	it("never locks on inactive (a banner, Control Center, the prompt itself)", () => {
		const back = run(
			[at("inactive", 1000), at("active", 1000 + 10 * MINUTE)],
			unlocked(0)
		);
		expect(appLockView(back).status).toBe("unlocked");
	});

	it("still unlocks once, and a cancel leaves Unlock with no second prompt", () => {
		const prompting = startPrompt(
			run([on(0), at("active", 0)], initialAppLock(true))
		);
		const cancelled = result(prompting, "cancelled");
		expect(appLockView(cancelled)).toMatchObject({
			prompt: null,
			status: "locked",
		});
		expect(appLockView(result(prompting, "success")).status).toBe("unlocked");
	});
});

describe("changing the timeout", () => {
	it("doesn't prompt or cover", () => {
		const changed = appLockStep(unlocked(MINUTE), pick(0));
		expect(appLockView(changed)).toMatchObject({
			covered: false,
			on: true,
			prompt: null,
			status: "unlocked",
		});
	});

	it("applies to the next return: raised, a short absence stays open", () => {
		const raised = appLockStep(unlocked(MINUTE), pick(15 * MINUTE));
		expect(appLockView(awayFor(raised, 5 * MINUTE)).status).toBe("unlocked");
	});

	it("applies to the next return: lowered to Immediately, any return locks", () => {
		const lowered = appLockStep(unlocked(15 * MINUTE), pick(0));
		expect(appLockView(awayFor(lowered, 1)).status).toBe("locked");
	});

	it("changes nothing while the lock is off or loading", () => {
		const off = run(
			[{ enabled: false, timeoutMs: MINUTE, type: "setting-loaded" }],
			initialAppLock(true)
		);
		const loading = initialAppLock(true);
		for (const state of [off, loading]) {
			expect(appLockStep(state, pick(0))).toBe(state);
		}
	});

	it("still lands once the app has locked, so undoing a late failed save sticks", () => {
		const locked = run([on(MINUTE)], initialAppLock(true));
		const undone = appLockStep(locked, pick(5 * MINUTE));
		expect(undone.timeoutMs).toBe(5 * MINUTE);
		expect(appLockView(undone)).toEqual(appLockView(locked));
	});

	it("still lands while a turn-off prompt runs, and leaves the prompt alone", () => {
		const prompting = startPrompt(appLockStep(unlocked(MINUTE), DISABLE));
		const picked = appLockStep(prompting, pick(0));
		expect(picked.timeoutMs).toBe(0);
		expect(picked.unlocking).toEqual(prompting.unlocking);
		expect(appLockView(picked)).toEqual(appLockView(prompting));
	});
});

describe("Immediately where the prompt leaves the app (Android 9–10)", () => {
	const leaves = () => initialAppLock(true, { promptLeavesApp: true });

	/** Turning the lock off, through the prompt's own passcode screen. */
	const turningOff = () =>
		appLockStep(
			startPrompt(appLockStep(unlocked(0, leaves()), DISABLE)),
			at("background", 100)
		);

	it("a cancelled turn-off stays unlocked and on, whichever comes back first", () => {
		const away = turningOff();
		const resultFirst = appLockStep(
			result(away, "cancelled"),
			at("active", 5000)
		);
		const activeFirst = result(
			appLockStep(away, at("active", 5000)),
			"cancelled"
		);
		for (const back of [resultFirst, activeFirst]) {
			expect(appLockView(back)).toMatchObject({
				covered: false,
				on: true,
				prompt: null,
				status: "unlocked",
			});
		}
	});

	it("a confirmed turn-off turns it off", () => {
		const back = result(
			appLockStep(turningOff(), at("active", 5000)),
			"success"
		);
		expect(appLockView(back).status).toBe("off");
	});

	it("a cancelled turn-off after more than a minute away locks", () => {
		const back = result(
			appLockStep(turningOff(), at("active", 100 + MINUTE)),
			"cancelled"
		);
		expect(appLockView(back)).toMatchObject({
			prompt: "unlock",
			status: "locked",
		});
	});

	it("an unlock through the passcode screen doesn't loop: a cancel leaves Unlock", () => {
		const prompting = startPrompt(run([on(0), at("active", 0)], leaves()));
		const back = result(
			run([at("background", 100), at("active", 5000)], prompting),
			"cancelled"
		);
		expect(appLockView(back)).toMatchObject({ prompt: null, status: "locked" });
		const opened = result(
			run([at("background", 100), at("active", 5000)], prompting),
			"success"
		);
		expect(appLockView(opened).status).toBe("unlocked");
	});

	it("a background with no prompt running still locks at once", () => {
		expect(appLockView(awayFor(unlocked(0, leaves()), 0)).status).toBe(
			"locked"
		);
	});

	it("a later background, after the passcode screen, counts in full", () => {
		const back = run(
			[at("active", 5000), at("background", 6000), at("active", 6001)],
			result(turningOff(), "cancelled")
		);
		expect(appLockView(back).status).toBe("locked");
	});
});
