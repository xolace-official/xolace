import { describe, expect, it } from "vitest";
import { appLockStep, initialAppLock } from "./app-lock-model";
import type { AppLockEvent } from "./app-lock-types";
import { appLockView } from "./app-lock-view";

/**
 * Navigation the app starts by itself waits from the moment the app leaves, not from the
 * lock on return: on iOS a link or a notification tap can reach JS before "active" (#1140).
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
const run = (events: readonly AppLockEvent[]) =>
	events.reduce(appLockStep, initialAppLock(true, { signedInNow: true }));
const holds = (events: readonly AppLockEvent[]) =>
	appLockView(run(events)).holdsNavigation;

describe("holding navigation while away", () => {
	it("holds from the background with the lock on, before the return decides", () => {
		const away = [setting(true), at("inactive", 0), at("background", 0)];
		expect(holds(away)).toBe(true);
		expect(appLockView(run(away)).covered).toBe(false);
		expect(holds([...away, at("inactive", MINUTE * 2)])).toBe(true);
	});

	it("keeps holding on a return that locks", () => {
		expect(
			holds([setting(true), at("background", 0), at("active", MINUTE * 2)])
		).toBe(true);
	});
});
