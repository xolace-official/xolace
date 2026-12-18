import { describe, expect, it } from "vitest";
import { appLockStep, initialAppLock } from "./app-lock-model";
import type { AppLockEvent } from "./app-lock-types";
import { appLockView } from "./app-lock-view";

/**
 * Screen privacy (#1141): the private screens block capture only while the lock is on and
 * the app is open, and iOS blurs the app switcher whenever the lock is on.
 */
const MINUTE = 60_000;
const at = (
	state: "active" | "inactive" | "background",
	time: number
): AppLockEvent => ({ at: time, state, steady: time, type: "app-state" });
const setting = (enabled: boolean): AppLockEvent => ({
	enabled,
	timeoutMs: MINUTE,
	type: "setting-loaded",
});
const run = (events: readonly AppLockEvent[], signedInNow = true) =>
	events.reduce(appLockStep, initialAppLock(true, { signedInNow }));
const privacy = (events: readonly AppLockEvent[], signedInNow = true) => {
	const { blocksCapture, blursSwitcher } = appLockView(
		run(events, signedInNow)
	);
	return { blocksCapture, blursSwitcher };
};

describe("screen privacy from the app lock", () => {
	it("blocks and blurs while the lock is on and open", () => {
		expect(privacy([setting(true)])).toEqual({
			blocksCapture: true,
			blursSwitcher: true,
		});
	});

	it("keeps both while away, so Android's recents preview stays hidden", () => {
		expect(privacy([setting(true), at("background", 0)])).toEqual({
			blocksCapture: true,
			blursSwitcher: true,
		});
	});

	it("lets capture through while covered, so crisis help in the cover can be kept", () => {
		const locked = [
			setting(true),
			at("background", 0),
			at("active", MINUTE * 2),
		];
		expect(privacy(locked)).toEqual({
			blocksCapture: false,
			blursSwitcher: true,
		});
		expect(privacy([setting(true)], false)).toEqual({
			blocksCapture: false,
			blursSwitcher: true,
		});
	});

	it("does nothing while the setting is read, or when it couldn't be", () => {
		const none = { blocksCapture: false, blursSwitcher: false };
		expect(privacy([])).toEqual(none);
		expect(privacy([{ type: "setting-failed" }]).blocksCapture).toBe(false);
	});

	it("does nothing with the lock off", () => {
		expect(privacy([setting(false)])).toEqual({
			blocksCapture: false,
			blursSwitcher: false,
		});
	});
});
