/**
 * The timeout the user picks (#1138): each choice's boundary, "Immediately", changing it,
 * and the prompt's passcode screen where it leaves the app (Android 7–10).
 */
import { describe, expect, it } from "vitest";
import { appLockStep, initialAppLock } from "./app-lock-model";
import { LOCK_TIMEOUTS } from "./app-lock-setting";
import type { AppLockEvent, AppLockState } from "./app-lock-types";
import { appLockView } from "./app-lock-view";
import { PROMPT_GRACE_MS, PROMPT_SETTLE_MS } from "./away-clock";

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
): AppLockEvent => ({ at: time, state, steady: time, type: "app-state" });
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

	it("never locks on inactive (a banner, Control Center, the prompt itself)", () => {
		const back = run(
			[at("inactive", 1000), at("active", 1000 + 10 * MINUTE)],
			unlocked(0)
		);
		expect(appLockView(back).status).toBe("unlocked");
	});

	it("unlocks through the prompt's own inactive spell, then the next return locks", () => {
		const prompting = startPrompt(
			run([on(0), at("active", 0)], initialAppLock(true))
		);
		const through = (outcome: "success" | "cancelled") =>
			appLockStep(
				result(appLockStep(prompting, at("inactive", 10)), outcome, 15),
				at("active", 20)
			);
		expect(appLockView(through("cancelled"))).toMatchObject({
			prompt: null,
			status: "locked",
		});
		const opened = through("success");
		expect(appLockView(opened).status).toBe("unlocked");
		expect(appLockView(awayFor(opened, 1)).status).toBe("locked");
	});
});

describe("changing the timeout", () => {
	it("takes the new timeout, and doesn't prompt or cover", () => {
		const changed = appLockStep(unlocked(MINUTE), pick(0));
		expect(changed.timeoutMs).toBe(0);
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

	it("wins over a read of the setting that was under way when it was picked", () => {
		const unknown = { ...unlocked(MINUTE), settingUnknown: true };
		const picked = appLockStep(unknown, pick(0));
		const read = appLockStep(picked, on(MINUTE));
		expect(read.timeoutMs).toBe(0);
	});

	it("still lands while a turn-off prompt runs, and leaves the prompt alone", () => {
		const prompting = startPrompt(appLockStep(unlocked(MINUTE), DISABLE));
		const picked = appLockStep(prompting, pick(0));
		expect(picked.timeoutMs).toBe(0);
		expect(picked.unlocking).toEqual(prompting.unlocking);
		expect(appLockView(picked)).toEqual(appLockView(prompting));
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

	const UNLOCKED_ON = {
		covered: false,
		on: true,
		prompt: null,
		status: "unlocked",
	} as const;

	it("on Immediately, a cancelled turn-off stays unlocked, the result just before the return or after it", () => {
		const resultFirst = appLockStep(
			result(turningOff(), "cancelled", 4800),
			at("active", 5000)
		);
		const activeFirst = result(
			appLockStep(turningOff(), at("active", 5000)),
			"cancelled",
			5100
		);
		for (const back of [resultFirst, activeFirst]) {
			expect(appLockView(back)).toMatchObject(UNLOCKED_ON);
		}
	});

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

	it("on 1 minute, leaving after the result runs the minute from the result", () => {
		const left = result(turningOff(MINUTE), "cancelled", 300);
		const soon = appLockStep(left, at("active", 300 + MINUTE - 1));
		expect(appLockView(soon)).toMatchObject(UNLOCKED_ON);
		const late = appLockStep(left, at("active", 300 + MINUTE));
		expect(appLockView(late).status).toBe("locked");
	});

	it("on 1 minute, a slow passcode entry then a cancelled turn-off stays unlocked", () => {
		const slow = 100 + PROMPT_GRACE_MS - 1000;
		const resultFirst = appLockStep(
			result(turningOff(MINUTE), "cancelled", slow - 200),
			at("active", slow)
		);
		const activeFirst = result(
			appLockStep(turningOff(MINUTE), at("active", slow)),
			"cancelled",
			slow + 100
		);
		for (const back of [resultFirst, activeFirst]) {
			expect(appLockView(back)).toMatchObject(UNLOCKED_ON);
		}
	});

	it("a prompt still pending past the grace counts the rest against the timeout", () => {
		const pastGrace = result(
			appLockStep(turningOff(), at("active", 100 + PROMPT_GRACE_MS + 1)),
			"cancelled",
			100 + PROMPT_GRACE_MS + 50
		);
		expect(appLockView(pastGrace)).toMatchObject({
			prompt: "unlock",
			status: "locked",
		});
		const withinMinute = result(
			appLockStep(
				turningOff(MINUTE),
				at("active", 100 + PROMPT_GRACE_MS + MINUTE - 1)
			),
			"cancelled",
			100 + PROMPT_GRACE_MS + MINUTE
		);
		expect(appLockView(withinMinute)).toMatchObject(UNLOCKED_ON);
	});

	it("time past the grace before a result that came while away still counts", () => {
		// Cancelled 30 s past the grace, behind the passcode screen: 30 s of the minute are gone.
		const late = 100 + PROMPT_GRACE_MS + 30_000;
		const left = result(turningOff(MINUTE), "cancelled", late);
		expect(appLockView(left)).toMatchObject(UNLOCKED_ON);
		const soon = appLockStep(left, at("active", late + 29_000));
		expect(appLockView(soon)).toMatchObject(UNLOCKED_ON);
		const later = appLockStep(left, at("active", late + 30_000));
		expect(appLockView(later).status).toBe("locked");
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

		it("unlocked: back past the grace, it's over, the switch works and a late answer is ignored", () => {
			const pending = turningOff(MINUTE);
			const generation = pending.unlocking?.generation ?? -1;
			const back = appLockStep(pending, at("active", PAST_GRACE));
			expect(appLockView(back)).toMatchObject({
				...UNLOCKED_ON,
				unlocking: false,
			});
			expect(appLockStep(back, DISABLE).due).toBe("disable");
			const late = lateAnswer(back, generation, PAST_GRACE + 10);
			expect(appLockView(late).status).toBe("unlocked");
			// No fresh grace for the next absence.
			const next = run(
				[at("background", 10 * MINUTE), at("active", 11 * MINUTE)],
				late
			);
			expect(appLockView(next).status).toBe("locked");
		});

		it("unlocked on Immediately: back past the grace locks", () => {
			const back = appLockStep(turningOff(0), at("active", PAST_GRACE));
			expect(appLockView(back)).toMatchObject({
				prompt: "unlock",
				status: "locked",
				unlocking: false,
			});
		});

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

		it("locked, back before the grace with no answer: leaving and coming back prompts again", () => {
			const prompting = startPrompt(run([on(0), at("active", 0)], leaves()));
			const back = run(
				[
					at("background", 100),
					at("active", 5000),
					at("background", 6000),
					at("active", 7000),
				],
				prompting
			);
			expect(appLockView(back)).toMatchObject({
				prompt: "unlock",
				unlocking: false,
			});
		});
	});

	it("a confirmed turn-off turns it off", () => {
		const back = result(
			appLockStep(turningOff(), at("active", 5000)),
			"success",
			5100
		);
		expect(appLockView(back).status).toBe("off");
	});

	it("an unlock through the passcode screen doesn't loop: a cancel leaves Unlock", () => {
		const prompting = startPrompt(run([on(0), at("active", 0)], leaves()));
		const behind = appLockStep(prompting, at("background", 100));
		const cancelled = appLockStep(
			result(behind, "cancelled", 4800),
			at("active", 5000)
		);
		expect(appLockView(cancelled)).toMatchObject({
			prompt: null,
			status: "locked",
		});
		const opened = appLockStep(
			result(behind, "success", 4800),
			at("active", 5000)
		);
		expect(appLockView(opened).status).toBe("unlocked");
	});

	it("on Immediately, a successful unlock stays open however late JS sees the return", () => {
		const prompting = startPrompt(run([on(0), at("active", 0)], leaves()));
		const behind = appLockStep(prompting, at("background", 100));
		const opened = result(behind, "success", 4800);
		const lateActive = appLockStep(
			opened,
			at("active", 4800 + PROMPT_SETTLE_MS + 500)
		);
		expect(appLockView(lateActive)).toMatchObject(UNLOCKED_ON);
		expect(appLockView(awayFor(lateActive, 1)).status).toBe("locked");
	});

	it("a background with no prompt running locks at once on Immediately", () => {
		expect(appLockView(awayFor(unlocked(0, leaves()), 0)).status).toBe(
			"locked"
		);
	});

	it("the next background after the passcode screen gets no grace or settle of its own", () => {
		const returned = appLockStep(
			result(turningOff(), "cancelled", 4800),
			at("active", 5000)
		);
		const back = run(
			[at("background", 6000), at("active", 6000 + PROMPT_SETTLE_MS - 1)],
			returned
		);
		expect(appLockView(back).status).toBe("locked");
	});
});
