import { describe, expect, it } from "vitest";
import { appLockStep, initialAppLock } from "./app-lock-model";
import type { AppLockEvent, AppLockState } from "./app-lock-types";
import { appLockView } from "./app-lock-view";
import { PROMPT_GRACE_MS } from "./away-clock";

const MINUTE = 60_000;

const run = (events: readonly AppLockEvent[], start = initialAppLock(true)) =>
	events.reduce(appLockStep, start);

const ON: AppLockEvent = {
	enabled: true,
	timeoutMs: MINUTE,
	type: "setting-loaded",
};
const OFF: AppLockEvent = {
	enabled: false,
	timeoutMs: MINUTE,
	type: "setting-loaded",
};
const DISABLE: AppLockEvent = { phoneCanConfirm: true, type: "disable" };
const at = (
	state: "active" | "inactive" | "background",
	time: number
): AppLockEvent => ({ at: time, state, steady: time, type: "app-state" });

/** Starts whatever prompt the view asks for, as the data hook does. */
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
	outcome: "success" | "cancelled" | "failed" | "no_passcode",
	time = 0
) =>
	appLockStep(state, {
		at: time,
		generation: state.unlocking?.generation ?? -1,
		result: outcome,
		steady: time,
		type: "unlock-result",
	});

/** Locked with the lock on, prompted once and unlocked. */
const unlocked = (start = 0) =>
	result(startPrompt(run([ON, at("active", start)])), "success");

describe("a cold start", () => {
	it("is covered while the setting loads", () => {
		expect(appLockView(initialAppLock(true))).toMatchObject({
			covered: true,
			prompt: null,
			status: "loading",
		});
	});

	it("locks when the lock is on, and asks for the prompt at once", () => {
		expect(appLockView(run([ON]))).toMatchObject({
			covered: true,
			prompt: "unlock",
			status: "locked",
		});
	});

	it("stays locked, never off, when the setting can't be read", () => {
		expect(appLockView(run([{ type: "setting-failed" }]))).toMatchObject({
			covered: true,
			prompt: "unlock",
			status: "locked",
		});
	});
});

describe("a setting that couldn't be read", () => {
	const FAILED: AppLockEvent = { type: "setting-failed" };
	const openUnread = () =>
		result(startPrompt(run([FAILED, at("active", 0)])), "success");

	it("can't undo the user's own choice with a read from before it", () => {
		const off = result(
			startPrompt(appLockStep(openUnread(), DISABLE)),
			"success"
		);
		expect(off.settingUnknown).toBe(false);
		const onAgain = appLockStep(off, { type: "enable" });
		expect(appLockView(appLockStep(onAgain, OFF))).toMatchObject({
			on: true,
			status: "unlocked",
		});
	});
});

describe("right after a sign-in", () => {
	const signedIn = initialAppLock(true, { signedInNow: true });

	it("still locks when the setting can't be read", () => {
		expect(
			appLockView(appLockStep(signedIn, { type: "setting-failed" })).status
		).toBe("locked");
	});
});

describe("the away clock", () => {
	it("never starts on inactive, as the system prompt itself makes iOS inactive", () => {
		const back = run(
			[at("inactive", 1000), at("active", 1000 + 10 * MINUTE)],
			unlocked()
		);
		expect(appLockView(back).status).toBe("unlocked");
	});
});

describe("the automatic prompt", () => {
	it("keeps a running prompt, and its result, through the inactive it causes", () => {
		const prompting = startPrompt(run([ON, at("active", 0)]));
		// iOS: the system prompt makes the app inactive, then active, before it answers.
		const during = run([at("inactive", 10), at("active", 20)], prompting);
		expect(appLockView(during)).toMatchObject({
			prompt: null,
			unlocking: true,
		});
		expect(during.generation).toBe(prompting.generation);
		expect(appLockView(result(during, "success")).status).toBe("unlocked");
	});

	it("is asked for again by the Unlock button", () => {
		const cancelled = result(
			startPrompt(run([ON, at("active", 0)])),
			"cancelled"
		);
		expect(appLockView(appLockStep(cancelled, { type: "unlock" })).prompt).toBe(
			"unlock"
		);
	});
});

describe("an unlock result", () => {
	it("stays locked with a message when it failed", () => {
		const failed = result(startPrompt(run([ON, at("active", 0)])), "failed");
		expect(appLockView(failed)).toMatchObject({
			message: "failed",
			prompt: null,
			status: "locked",
		});
	});

	it("is ignored when it arrives after a background transition", () => {
		const prompting = startPrompt(run([ON, at("active", 0)]));
		const left = appLockStep(prompting, at("background", 100));
		const stale = appLockStep(left, {
			at: 0,
			generation: prompting.unlocking?.generation ?? -1,
			result: "success",
			steady: 0,
			type: "unlock-result",
		});
		expect(appLockView(stale)).toMatchObject({
			covered: true,
			status: "locked",
			unlocking: false,
		});
	});

	it("where the prompt leaves the app, a cancelled disable past the grace and the timeout locks", () => {
		const leaves = initialAppLock(true, { promptLeavesApp: true });
		const open = result(
			startPrompt(run([ON, at("active", 0)], leaves)),
			"success"
		);
		const prompting = startPrompt(appLockStep(open, DISABLE));
		const away = appLockStep(prompting, at("background", 100));
		const late = 100 + PROMPT_GRACE_MS + MINUTE + 200;
		// Either order: the result just before the app is active again, or after.
		const resultFirst = appLockStep(
			result(away, "cancelled", late - 200),
			at("active", late)
		);
		const activeFirst = result(
			appLockStep(away, at("active", late)),
			"cancelled",
			late + 100
		);
		for (const back of [resultFirst, activeFirst]) {
			expect(appLockView(back)).toMatchObject({
				covered: true,
				prompt: "unlock",
				status: "locked",
			});
		}
	});

	it("where the prompt leaves the app, a background with no prompt running still counts", () => {
		const leaves = initialAppLock(true, { promptLeavesApp: true });
		const open = result(
			startPrompt(run([ON, at("active", 0)], leaves)),
			"success"
		);
		const back = run(
			[at("background", 1000), at("active", 1000 + MINUTE)],
			open
		);
		expect(appLockView(back)).toMatchObject({
			prompt: "unlock",
			status: "locked",
		});
	});
});

describe("turning the lock on and off", () => {
	it("turning it off asks for the prompt and stays on until it succeeds", () => {
		const asking = appLockStep(unlocked(), DISABLE);
		expect(appLockView(asking)).toMatchObject({
			prompt: "disable",
			status: "unlocked",
		});
		expect(appLockView(result(startPrompt(asking), "success"))).toMatchObject({
			covered: false,
			prompt: null,
			status: "off",
		});
	});

	it("a disable that went to the background is ignored", () => {
		const prompting = startPrompt(appLockStep(unlocked(), DISABLE));
		const stale = appLockStep(appLockStep(prompting, at("background", 100)), {
			at: 0,
			generation: prompting.unlocking?.generation ?? -1,
			result: "success",
			steady: 0,
			type: "unlock-result",
		});
		expect(appLockView(stale).status).not.toBe("off");
	});

	it("can't be turned off while locked", () => {
		const locked = run([ON, at("active", 0)]);
		const asked = appLockStep(locked, DISABLE);
		expect(appLockView(asked).prompt).toBe("unlock");
		expect(
			appLockView(
				result(
					appLockStep(asked, { purpose: "unlock", type: "unlock-started" }),
					"success"
				)
			).status
		).toBe("unlocked");
	});
});
