import { describe, expect, it } from "vitest";
import { appLockStep, initialAppLock } from "./app-lock-model";
import { DEFAULT_TIMEOUT_MS } from "./app-lock-setting";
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
	const prompt = appLockView(state).prompt;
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

	it("waits to prompt until the app is in the foreground", () => {
		const locked = run([ON], initialAppLock(false));
		expect(appLockView(locked).prompt).toBeNull();
		expect(appLockView(appLockStep(locked, at("active", 0))).prompt).toBe(
			"unlock"
		);
	});

	it("is off, uncovered, when the lock is off", () => {
		expect(appLockView(run([OFF]))).toMatchObject({
			covered: false,
			prompt: null,
			status: "off",
		});
	});

	it("stays locked, never off, when the setting can't be read", () => {
		expect(appLockView(run([{ type: "setting-failed" }]))).toMatchObject({
			covered: true,
			prompt: "unlock",
			status: "locked",
		});
	});

	it("a setting that arrives after the first one changes nothing", () => {
		expect(appLockView(run([ON, OFF])).status).toBe("locked");
	});
});

describe("a setting that couldn't be read", () => {
	const FAILED: AppLockEvent = { type: "setting-failed" };
	const LONG: AppLockEvent = {
		enabled: true,
		timeoutMs: 5 * MINUTE,
		type: "setting-loaded",
	};

	it("is asked for again until a read succeeds", () => {
		expect(run([FAILED]).settingUnknown).toBe(true);
		expect(run([FAILED, OFF]).settingUnknown).toBe(false);
		expect(run([ON]).settingUnknown).toBe(false);
	});

	it("turns the lock off when the read finally says off", () => {
		expect(appLockView(run([FAILED, at("active", 0), OFF]))).toMatchObject({
			covered: false,
			on: false,
			prompt: null,
			status: "off",
		});
	});

	it("keeps an unlocked app unlocked, on the stored timeout, when the read says on", () => {
		const open = result(startPrompt(run([FAILED, at("active", 0)])), "success");
		const read = appLockStep(open, LONG);
		expect(appLockView(read)).toMatchObject({ on: true, status: "unlocked" });
		expect(read.timeoutMs).toBe(5 * MINUTE);
	});

	it("keeps a locked app locked when the read says on", () => {
		expect(appLockView(run([FAILED, at("active", 0), LONG])).status).toBe(
			"locked"
		);
	});

	it("waits for a running prompt before turning the lock off", () => {
		const prompting = startPrompt(run([FAILED, at("active", 0)]));
		const read = appLockStep(prompting, OFF);
		expect(appLockView(read)).toMatchObject({
			status: "locked",
			unlocking: true,
		});
		expect(read.settingUnknown).toBe(true);
	});
	const openUnread = () =>
		result(startPrompt(run([FAILED, at("active", 0)])), "success");

	it("locks at once on a return while its timeout is unknown", () => {
		const back = run(
			[at("background", 1000), at("active", 1001)],
			openUnread()
		);
		expect(appLockView(back).status).toBe("locked");
	});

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

	it("can't undo an off without a prompt either", () => {
		const off = appLockStep(openUnread(), {
			phoneCanConfirm: false,
			type: "disable",
		});
		expect(off.settingUnknown).toBe(false);
		expect(appLockView(appLockStep(off, ON)).status).toBe("off");
	});

	it("takes the default timeout, never one it didn't read, when the user sets the lock", () => {
		expect(openUnread().timeoutMs).toBeNull();
		const off = result(
			startPrompt(appLockStep(openUnread(), DISABLE)),
			"success"
		);
		expect(off.timeoutMs).toBe(DEFAULT_TIMEOUT_MS);
		expect(appLockStep(off, { type: "enable" }).timeoutMs).toBe(
			DEFAULT_TIMEOUT_MS
		);
	});

	it("keeps a timeout it did read when the user sets the lock", () => {
		const off = result(
			startPrompt(appLockStep(unlocked(), DISABLE)),
			"success"
		);
		expect(appLockStep(off, { type: "enable" }).timeoutMs).toBe(MINUTE);
	});
});

describe("right after a sign-in", () => {
	const signedIn = initialAppLock(true, { signedInNow: true });

	it("opens unlocked, with no prompt, when the lock is on", () => {
		expect(appLockView(run([ON], signedIn))).toMatchObject({
			covered: false,
			on: true,
			prompt: null,
			status: "unlocked",
		});
	});

	it("still runs the away clock afterwards", () => {
		const back = run([ON, at("background", 0), at("active", MINUTE)], signedIn);
		expect(appLockView(back)).toMatchObject({
			prompt: "unlock",
			status: "locked",
		});
	});

	it("still locks when the setting can't be read", () => {
		expect(
			appLockView(appLockStep(signedIn, { type: "setting-failed" })).status
		).toBe("locked");
	});

	it("a cold start with a restored session still locks", () => {
		expect(appLockView(run([ON], initialAppLock(true))).status).toBe("locked");
	});
});

describe("the away clock", () => {
	it("stays unlocked just under the timeout", () => {
		const back = run(
			[at("background", 1000), at("active", 1000 + MINUTE - 1)],
			unlocked()
		);
		expect(appLockView(back).status).toBe("unlocked");
	});

	it("locks at the timeout", () => {
		const back = run(
			[at("background", 1000), at("active", 1000 + MINUTE)],
			unlocked()
		);
		expect(appLockView(back)).toMatchObject({
			covered: true,
			prompt: "unlock",
			status: "locked",
		});
	});

	it("locks over the timeout", () => {
		const back = run(
			[at("background", 1000), at("active", 1000 + 5 * MINUTE)],
			unlocked()
		);
		expect(appLockView(back).status).toBe("locked");
	});

	it("never starts on inactive, as the system prompt itself makes iOS inactive", () => {
		const back = run(
			[at("inactive", 1000), at("active", 1000 + 10 * MINUTE)],
			unlocked()
		);
		expect(appLockView(back).status).toBe("unlocked");
	});

	it("counts from going to the background, not from a later inactive", () => {
		const back = run(
			[
				at("inactive", 1000),
				at("background", 2000),
				at("inactive", 2000 + MINUTE - 10),
				at("active", 2000 + MINUTE),
			],
			unlocked()
		);
		expect(appLockView(back).status).toBe("locked");
	});

	it("locks when the clock was set back while away", () => {
		const back = run(
			[
				{
					at: 10 * 60 * MINUTE,
					state: "background",
					steady: 0,
					type: "app-state",
				},
				{
					at: 9 * 60 * MINUTE,
					state: "active",
					steady: 5000,
					type: "app-state",
				},
			],
			unlocked()
		);
		expect(appLockView(back).status).toBe("locked");
	});

	it("starts again from zero after each return", () => {
		const back = run(
			[
				at("background", 1000),
				at("active", 1000 + MINUTE - 1),
				at("background", 2 * MINUTE),
				at("active", 3 * MINUTE - 1),
			],
			unlocked()
		);
		expect(appLockView(back).status).toBe("unlocked");
	});

	it("with Immediately (0), locks on any return from the background", () => {
		const immediately: AppLockEvent = {
			enabled: true,
			timeoutMs: 0,
			type: "setting-loaded",
		};
		const open = result(
			startPrompt(run([immediately, at("active", 0)])),
			"success"
		);
		const back = run([at("background", 5000), at("active", 5000)], open);
		expect(appLockView(back).status).toBe("locked");
	});

	it("is ignored while the lock is off", () => {
		const back = run([
			OFF,
			at("active", 0),
			at("background", 1000),
			at("active", 1000 + 60 * MINUTE),
		]);
		expect(appLockView(back)).toMatchObject({
			covered: false,
			prompt: null,
			status: "off",
		});
	});
});

describe("the automatic prompt", () => {
	it("is asked for exactly once per lock", () => {
		const prompting = startPrompt(run([ON, at("active", 0)]));
		expect(appLockView(prompting)).toMatchObject({
			prompt: null,
			unlocking: true,
		});
		const cancelled = result(prompting, "cancelled");
		expect(appLockView(cancelled)).toMatchObject({
			covered: true,
			prompt: null,
			status: "locked",
			unlocking: false,
		});
	});

	it("isn't asked for again by the prompt's own inactive and active", () => {
		const prompting = startPrompt(run([ON, at("active", 0)]));
		const cancelled = run(
			[at("inactive", 10), at("active", 20)],
			result(prompting, "cancelled")
		);
		expect(appLockView(cancelled).prompt).toBeNull();
	});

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

	it("comes back once when a locked app returns from the background", () => {
		const cancelled = result(
			startPrompt(run([ON, at("active", 0)])),
			"cancelled"
		);
		const back = run([at("background", 100), at("active", 200)], cancelled);
		expect(appLockView(back).prompt).toBe("unlock");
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

	it("isn't asked for while one is already running", () => {
		const prompting = startPrompt(run([ON, at("active", 0)]));
		expect(
			appLockView(appLockStep(prompting, { type: "unlock" })).prompt
		).toBeNull();
	});

	it("is asked for again by the next lock", () => {
		const relocked = run(
			[at("background", 1000), at("active", 1000 + MINUTE)],
			unlocked()
		);
		expect(appLockView(relocked).prompt).toBe("unlock");
	});
});

describe("an unlock result", () => {
	it("unlocks on success", () => {
		expect(appLockView(unlocked())).toMatchObject({
			covered: false,
			message: null,
			status: "unlocked",
			unlocking: false,
		});
	});

	it("stays locked with a message when it failed", () => {
		const failed = result(startPrompt(run([ON, at("active", 0)])), "failed");
		expect(appLockView(failed)).toMatchObject({
			message: "failed",
			prompt: null,
			status: "locked",
		});
	});

	it("says to set a passcode when the phone has none", () => {
		const none = result(startPrompt(run([ON, at("active", 0)])), "no_passcode");
		expect(appLockView(none)).toMatchObject({
			message: "no_passcode",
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

	it("after a stale one, the return prompts again", () => {
		const prompting = startPrompt(run([ON, at("active", 0)]));
		const stale = appLockStep(appLockStep(prompting, at("background", 100)), {
			at: 0,
			generation: prompting.unlocking?.generation ?? -1,
			result: "success",
			steady: 0,
			type: "unlock-result",
		});
		expect(appLockView(appLockStep(stale, at("active", 200))).prompt).toBe(
			"unlock"
		);
	});

	it("where the prompt leaves the app (Android 7–10), its own background keeps the result", () => {
		const leaves = initialAppLock(true, { promptLeavesApp: true });
		const prompting = startPrompt(run([ON, at("active", 0)], leaves));
		const passcode = run(
			[at("background", 100), at("active", 2 * MINUTE)],
			prompting
		);
		expect(appLockView(passcode)).toMatchObject({
			prompt: null,
			status: "locked",
			unlocking: true,
		});
		expect(appLockView(result(passcode, "success")).status).toBe("unlocked");
	});

	it("where the prompt leaves the app, a disable survives the passcode screen", () => {
		const leaves = initialAppLock(true, { promptLeavesApp: true });
		const open = result(
			startPrompt(run([ON, at("active", 0)], leaves)),
			"success"
		);
		const prompting = startPrompt(appLockStep(open, DISABLE));
		const passcode = run([at("background", 100), at("active", 200)], prompting);
		expect(appLockView(result(passcode, "success")).status).toBe("off");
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

	it("where the prompt leaves the app, an unlock longer than the grace stays unlocked if its result comes first", () => {
		const leaves = initialAppLock(true, { promptLeavesApp: true });
		const prompting = startPrompt(run([ON, at("active", 0)], leaves));
		const away = appLockStep(prompting, at("background", 100));
		const late = 100 + PROMPT_GRACE_MS + 2 * MINUTE;
		const resultFirst = appLockStep(
			result(away, "success", late - 200),
			at("active", late)
		);
		expect(appLockView(resultFirst)).toMatchObject({
			covered: false,
			status: "unlocked",
		});
		// A return past the grace with no result means the prompt is over (its screen may be
		// gone for good), so a result after it is stale: the lock asks again.
		const activeFirst = result(
			appLockStep(away, at("active", late)),
			"success",
			late + 100
		);
		expect(appLockView(activeFirst)).toMatchObject({
			prompt: "unlock",
			status: "locked",
		});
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

	it("is ignored when no unlock is running", () => {
		const open = unlocked();
		expect(result(open, "success")).toEqual(open);
	});
});

describe("turning the lock on and off", () => {
	it("turning it on doesn't prompt or cover", () => {
		const on = run([OFF, at("active", 0), { type: "enable" }]);
		expect(appLockView(on)).toMatchObject({
			covered: false,
			prompt: null,
			status: "unlocked",
		});
	});

	it("once on, the away clock runs", () => {
		const back = run([
			OFF,
			at("active", 0),
			{ type: "enable" },
			at("background", 1000),
			at("active", 1000 + MINUTE),
		]);
		expect(appLockView(back).status).toBe("locked");
	});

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

	it("a cancelled disable leaves the lock on, without a message", () => {
		const cancelled = result(
			startPrompt(appLockStep(unlocked(), DISABLE)),
			"cancelled"
		);
		expect(appLockView(cancelled)).toMatchObject({
			message: null,
			prompt: null,
			status: "unlocked",
		});
	});

	it("a failed disable leaves the lock on", () => {
		const failed = result(
			startPrompt(appLockStep(unlocked(), DISABLE)),
			"failed"
		);
		expect(appLockView(failed).status).toBe("unlocked");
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

	it("turns off at once, without a prompt, when the phone can't confirm anyone", () => {
		const off = appLockStep(unlocked(), {
			phoneCanConfirm: false,
			type: "disable",
		});
		expect(appLockView(off)).toMatchObject({
			covered: false,
			on: false,
			prompt: null,
			status: "off",
		});
	});

	it("with no way to confirm, still can't be turned off while locked", () => {
		const locked = run([ON, at("active", 0)]);
		expect(
			appLockView(
				appLockStep(locked, { phoneCanConfirm: false, type: "disable" })
			).status
		).toBe("locked");
	});

	it("a prompt can't start for a purpose the view didn't ask for", () => {
		const open = unlocked();
		expect(
			appLockStep(open, { purpose: "disable", type: "unlock-started" })
		).toEqual(open);
	});

	it("turning it on while it is on changes nothing", () => {
		const open = unlocked();
		expect(appLockStep(open, { type: "enable" })).toEqual(open);
	});
});

describe("whether the lock is on", () => {
	it("is on while locked or unlocked, off while loading or turned off", () => {
		expect(appLockView(initialAppLock(true)).on).toBe(false);
		expect(appLockView(run([OFF])).on).toBe(false);
		expect(appLockView(run([ON])).on).toBe(true);
		expect(appLockView(unlocked()).on).toBe(true);
	});
});
