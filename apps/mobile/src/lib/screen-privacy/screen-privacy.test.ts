/**
 * The gate between the app lock and `expo-screen-capture`: which keys it holds, and when it
 * blurs the iOS app switcher. The native module is faked; its keys are a set, so what
 * matters is that each screen holds its own and that a key is let go only when its screen is.
 */
import { Platform } from "react-native";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const capture = vi.hoisted(() => ({
	allowScreenCaptureAsync: vi.fn(async (_key: string) => undefined),
	disableAppSwitcherProtectionAsync: vi.fn(async () => undefined),
	enableAppSwitcherProtectionAsync: vi.fn(async (_blur: number) => undefined),
	preventScreenCaptureAsync: vi.fn(async (_key: string) => undefined),
}));
vi.mock("expo-screen-capture", () => capture);
vi.unmock("@/lib/screen-privacy/screen-privacy");
const sentry = vi.hoisted(() => ({ captureException: vi.fn() }));
vi.mock("@sentry/react-native", () => sentry);

/** Lets the faked native calls settle, rejections included. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

type Gate = typeof import("./screen-privacy");
let gate: Gate;

const ON = { blocksCapture: true, blursSwitcher: true };
const COVERED = { blocksCapture: false, blursSwitcher: true };
const OFF = { blocksCapture: false, blursSwitcher: false };

const prevented = () =>
	capture.preventScreenCaptureAsync.mock.calls.map(([key]) => key);
const allowed = () =>
	capture.allowScreenCaptureAsync.mock.calls.map(([key]) => key);
const anyCall = () =>
	Object.values(capture).some((fn) => fn.mock.calls.length > 0);

beforeEach(async () => {
	vi.resetModules();
	gate = await import("./screen-privacy");
});

afterEach(() => {
	vi.useRealTimers();
	vi.clearAllMocks();
	(Platform as { OS: string }).OS = "ios";
});

describe("screen privacy with the lock off", () => {
	it("never calls screen capture, before or after the setting is known", () => {
		gate.showPrivateScreens(["talk-1"]);
		gate.followLock(OFF);
		gate.showPrivateScreens(["talk-1", "check-in-1"]);
		expect(anyCall()).toBe(false);
	});
});

describe("screen privacy with the lock on", () => {
	it("blocks each private screen on show under its own key", () => {
		gate.followLock(ON);
		gate.showPrivateScreens(["talk-1"]);
		gate.showPrivateScreens(["check-in-1", "talk-1"]);
		expect(prevented()).toEqual([
			"xolace.private.talk-1",
			"xolace.private.check-in-1",
		]);
	});

	it("lets go only of the screen that left, once it has slid away", () => {
		vi.useFakeTimers();
		gate.followLock(ON);
		gate.showPrivateScreens(["check-in-1", "talk-1"]);
		gate.showPrivateScreens(["talk-1"]);
		// The state moves as the pop starts; the screen is still on show, sliding out.
		expect(allowed()).toEqual([]);
		vi.runAllTimers();
		expect(allowed()).toEqual(["xolace.private.check-in-1"]);
	});

	it("keeps the block of a screen that comes back before it has slid away", () => {
		vi.useFakeTimers();
		gate.followLock(ON);
		gate.showPrivateScreens(["talk-1"]);
		gate.showPrivateScreens([]);
		gate.showPrivateScreens(["talk-1"]);
		vi.runAllTimers();
		expect(allowed()).toEqual([]);
		expect(prevented()).toEqual(["xolace.private.talk-1"]);
	});

	it("blocks the next screen before it lets go of the last", () => {
		vi.useFakeTimers();
		gate.followLock(ON);
		gate.showPrivateScreens(["talk-1"]);
		gate.showPrivateScreens(["chat-a"]);
		vi.runAllTimers();
		const blockChat =
			capture.preventScreenCaptureAsync.mock.invocationCallOrder[1];
		const releaseTalk =
			capture.allowScreenCaptureAsync.mock.invocationCallOrder[0];
		expect(blockChat).toBeLessThan(releaseTalk ?? 0);
	});

	it("lets go of every block at once when covered, and takes them back on unlock", () => {
		gate.followLock(ON);
		gate.showPrivateScreens(["check-in-1", "talk-1"]);
		gate.followLock(COVERED);
		expect(allowed().sort()).toEqual([
			"xolace.private.check-in-1",
			"xolace.private.talk-1",
		]);
		capture.preventScreenCaptureAsync.mockClear();
		gate.followLock(ON);
		expect(prevented().sort()).toEqual([
			"xolace.private.check-in-1",
			"xolace.private.talk-1",
		]);
	});

	it("blurs the iOS app switcher once, and turning the lock off lets go of everything", () => {
		gate.followLock(COVERED);
		gate.followLock(ON);
		gate.showPrivateScreens(["talk-1"]);
		expect(capture.enableAppSwitcherProtectionAsync).toHaveBeenCalledTimes(1);
		gate.followLock(OFF);
		expect(allowed()).toEqual(["xolace.private.talk-1"]);
		expect(capture.disableAppSwitcherProtectionAsync).toHaveBeenCalledTimes(1);
	});

	it("never asks Android for the app switcher blur it doesn't have", () => {
		(Platform as { OS: string }).OS = "android";
		gate.followLock(ON);
		gate.showPrivateScreens(["talk-1"]);
		gate.followLock(OFF);
		expect(capture.enableAppSwitcherProtectionAsync).not.toHaveBeenCalled();
		expect(capture.disableAppSwitcherProtectionAsync).not.toHaveBeenCalled();
		expect(prevented()).toEqual(["xolace.private.talk-1"]);
	});

	it("keeps a block taken again when an older call for the same screen fails late", async () => {
		let failFirst: (error: Error) => void = () => undefined;
		capture.preventScreenCaptureAsync.mockImplementationOnce(
			() =>
				new Promise((_, reject) => {
					failFirst = reject;
				})
		);
		gate.followLock(ON);
		gate.showPrivateScreens(["talk-1"]);
		gate.followLock(COVERED);
		gate.followLock(ON);
		failFirst(new Error("no key window"));
		await settle();
		gate.followLock(OFF);
		expect(allowed()).toEqual([
			"xolace.private.talk-1",
			"xolace.private.talk-1",
		]);
	});

	// The app lock follows every app state change, so a return to the app is a change too.
	it("reports a block that failed and tries it again at the next change", async () => {
		capture.preventScreenCaptureAsync.mockRejectedValueOnce(
			new Error("no key window")
		);
		gate.followLock(ON);
		gate.showPrivateScreens(["talk-1"]);
		await settle();
		expect(sentry.captureException).toHaveBeenCalledOnce();
		gate.followLock(ON);
		expect(prevented()).toEqual([
			"xolace.private.talk-1",
			"xolace.private.talk-1",
		]);
	});
});
