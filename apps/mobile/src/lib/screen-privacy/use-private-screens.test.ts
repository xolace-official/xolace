/**
 * The hook between the root navigation state and screen privacy: it passes the blocked
 * screens on show, only when that set changes, and lets go of them all when it unmounts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RootScreen } from "@/lib/root-screen";
import { renderHook } from "@/lib/test/mount-hook";

const nav = vi.hoisted(() => ({
	showPrivateScreens: vi.fn(),
	state: undefined as unknown,
}));
vi.mock("expo-router", () => ({ useRootNavigationState: () => nav.state }));
vi.mock("@/lib/screen-privacy/screen-privacy", () => ({
	showPrivateScreens: nav.showPrivateScreens,
}));

let usePrivateScreens: typeof import("./use-private-screens").usePrivateScreens;

/** Files share a worker's modules (`isolate: false`): load the hook fresh, so its mocks apply. */
beforeEach(async () => {
	vi.resetModules();
	({ usePrivateScreens } = await import("./use-private-screens"));
});

const REGISTRY: readonly RootScreen[] = [
	{ capture: "blocked", name: "talk" },
	{ capture: "blocked", name: "check-in", options: { presentation: "modal" } },
	{ capture: "follows", name: "kindling" },
];

const NOTHING = { allowedOnShow: false, keys: [] };

/** These routes in the signed-in stack, last on top. */
const stack = (...names: string[]) => ({
	index: 0,
	routes: [
		{
			key: "protected",
			name: "(protected)",
			state: { routes: names.map((name) => ({ key: `${name}-1`, name })) },
		},
	],
});

afterEach(() => {
	nav.state = undefined;
	vi.clearAllMocks();
});

describe("usePrivateScreens", () => {
	it("passes each blocked screen on show, apart", () => {
		nav.state = stack("(tabs)", "talk", "check-in");
		const hook = renderHook(() => usePrivateScreens(REGISTRY), {});
		expect(nav.showPrivateScreens).toHaveBeenLastCalledWith({
			allowedOnShow: false,
			keys: ["check-in-1", "talk-1"],
		});
		hook.unmount();
	});

	it("passes nothing new while the set stays the same, and an empty list when none show", () => {
		nav.state = stack("(tabs)", "talk");
		const hook = renderHook(() => usePrivateScreens(REGISTRY), {});
		nav.state = stack("(tabs)", "talk");
		hook.rerender({});
		expect(nav.showPrivateScreens).toHaveBeenCalledOnce();
		nav.state = stack("(tabs)", "talk", "kindling", "kindling");
		hook.rerender({});
		expect(nav.showPrivateScreens).toHaveBeenLastCalledWith(NOTHING);
		hook.unmount();
	});

	it("lets go of every screen when it unmounts", () => {
		nav.state = stack("(tabs)", "talk");
		const hook = renderHook(() => usePrivateScreens(REGISTRY), {});
		hook.unmount();
		expect(nav.showPrivateScreens).toHaveBeenLastCalledWith(NOTHING);
	});
});
