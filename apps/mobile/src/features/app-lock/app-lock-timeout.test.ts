/**
 * The timeout the user picks (#1138): each choice's boundary, "Immediately", changing it,
 * and the prompt's passcode screen where it leaves the app (Android 7–10).
 */
import { describe, expect, it } from "vitest";
import { appLockStep, initialAppLock } from "./app-lock-model";
import { LOCK_TIMEOUTS } from "./app-lock-setting";
import type { AppLockEvent, AppLockState } from "./app-lock-types";
import { appLockView } from "./app-lock-view";
import { PROMPT_GRACE_MS } from "./away-clock";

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
): AppLockEvent => ({ at: time, state, steady: time, type: "app-state" });
const DISABLE: AppLockEvent = { phoneCanConfirm: true, type: "disable" };

function startPrompt(state: AppLockState): AppLockState {
	const { prompt } = appLockView(state);
	if (!prompt) {
		throw new Error("no prompt was asked for");
	}
	return appLockStep(state, { purpose: prompt, type: "unlock-started" });
}

/** The prompt's result, `time` ms on both clocks (it matters only behind the passcode screen). */
const result = (
	state: AppLockState,
	outcome: "success" | "cancelled" | "failed",
	time = 0
) =>
	appLockStep(state, {
		at: time,
		generation: state.unlocking?.generation ?? -1,
		result: outcome,
		steady: time,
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
});

describe("where the prompt's passcode screen leaves the app (Android 7–10)", () => {
	const leaves = () => initialAppLock(true, { promptLeavesApp: true });

	/** Turning the lock off on this timeout, its passcode screen up from 100 ms. */
	const turningOff = (timeoutMs = 0) =>
		appLockStep(
			startPrompt(appLockStep(unlocked(timeoutMs, leaves()), DISABLE)),
			at("background", 100)
		);

	it("on Immediately, leaving after the result counts: the cancel, then Home, then back", () => {
		const back = appLockStep(
			result(turningOff(), "cancelled", 300),
			at("active", 5000)
		);
		expect(appLockView(back)).toMatchObject({
			prompt: "unlock",
			status: "locked",
		});
	});

	describe("a prompt that never answers (its screen was destroyed)", () => {
		const lateAnswer = (
			state: AppLockState,
			generation: number,
			time: number
		): AppLockState =>
			appLockStep(state, {
				at: time,
				generation,
				result: "success",
				steady: time,
				type: "unlock-result",
			});
		const PAST_GRACE = 100 + PROMPT_GRACE_MS + 1000;

		it("locked: back past the grace, Unlock works again and a late answer is ignored", () => {
			const prompting = startPrompt(run([on(0), at("active", 0)], leaves()));
			const generation = prompting.unlocking?.generation ?? -1;
			const behind = appLockStep(prompting, at("background", 100));
			const back = appLockStep(behind, at("active", PAST_GRACE));
			expect(appLockView(back)).toMatchObject({
				prompt: "unlock",
				status: "locked",
				unlocking: false,
			});
			const late = lateAnswer(back, generation, PAST_GRACE + 10);
			expect(appLockView(late).status).toBe("locked");
			// The late answer can also land while the next prompt runs: it leaves that one be.
			const again = startPrompt(back);
			const crossed = lateAnswer(again, generation, PAST_GRACE + 20);
			expect(crossed.unlocking).toEqual(again.unlocking);
			expect(appLockView(result(crossed, "success")).status).toBe("unlocked");
		});

		it("back before the grace with no answer, then away again: that absence gets no grace", () => {
			const pending = appLockStep(turningOff(0), at("active", 5000));
			expect(appLockView(pending).unlocking).toBe(true);
			const left = run([at("background", 6000), at("active", 6001)], pending);
			expect(appLockView(left)).toMatchObject({
				status: "locked",
				unlocking: false,
			});
		});
	});
});
