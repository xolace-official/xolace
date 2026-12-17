/**
 * The whole path from the root navigation state to the native calls, on the real root
 * screens: the walk, the hook and the gate, with only `expo-screen-capture` faked.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import { ROOT_SCREENS } from "./root-screens";

const capture = vi.hoisted(() => ({
	allowScreenCaptureAsync: vi.fn(async (_key: string) => undefined),
	disableAppSwitcherProtectionAsync: vi.fn(async () => undefined),
	enableAppSwitcherProtectionAsync: vi.fn(async (_blur: number) => undefined),
	preventScreenCaptureAsync: vi.fn(async (_key: string) => undefined),
}));
vi.mock("expo-screen-capture", () => capture);
vi.unmock("@/lib/screen-privacy/screen-privacy");
vi.mock("@sentry/react-native", () => ({ captureException: vi.fn() }));
const nav = vi.hoisted(() => ({ state: undefined as unknown }));
vi.mock("expo-router", () => ({ useRootNavigationState: () => nav.state }));

let followLock: typeof import("@/lib/screen-privacy/screen-privacy").followLock;
let usePrivateScreens: typeof import("@/lib/screen-privacy/use-private-screens").usePrivateScreens;

/** Files share a worker's modules (`isolate: false`): load the gate fresh, so its mocks apply. */
beforeEach(async () => {
	vi.resetModules();
	({ followLock } = await import("@/lib/screen-privacy/screen-privacy"));
	({ usePrivateScreens } = await import(
		"@/lib/screen-privacy/use-private-screens"
	));
});

/** These routes in the signed-in stack, last on top. */
const signedIn = (...names: string[]) => ({
	index: 0,
	routes: [
		{
			key: "protected",
			name: "(protected)",
			state: {
				routes: names.map((name, i) => ({ key: `${name}-${i}`, name })),
			},
		},
	],
});

const allowed = () =>
	capture.allowScreenCaptureAsync.mock.calls.map(([key]) => key);

beforeEach(() => {
	vi.useFakeTimers();
	followLock({ blocksCapture: true, blursSwitcher: true });
});

afterEach(() => {
	followLock({ blocksCapture: false, blursSwitcher: false });
	vi.useRealTimers();
	vi.clearAllMocks();
});

describe("screen privacy, from navigation to native", () => {
	it("lets crisis help opened from Talk be captured at once", () => {
		nav.state = signedIn("(tabs)", "talk");
		const host = renderHook(() => usePrivateScreens(ROOT_SCREENS), {});
		expect(capture.preventScreenCaptureAsync).toHaveBeenCalledWith(
			"xolace.private.talk-1"
		);
		nav.state = signedIn("(tabs)", "talk", "crisis-resources");
		host.rerender({});
		expect(allowed()).toEqual(["xolace.private.talk-1"]);
		host.unmount();
	});

	it("keeps Talk blocked while it slides away after it closes", () => {
		nav.state = signedIn("(tabs)", "talk");
		const host = renderHook(() => usePrivateScreens(ROOT_SCREENS), {});
		nav.state = signedIn("(tabs)");
		host.rerender({});
		expect(allowed()).toEqual([]);
		vi.runAllTimers();
		expect(allowed()).toEqual(["xolace.private.talk-1"]);
		host.unmount();
	});
});
