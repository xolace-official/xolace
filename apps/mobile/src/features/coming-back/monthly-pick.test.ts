/**
 * Only choosing to write to the month's question picks it. Failure mode: reading
 * it and going back takes a saved draft off the opening it was written under.
 */
import { act } from "react";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import { useAppStore } from "@/store/store";
import { NO_ITEMS } from "./coming-back-model";
import { FIXTURE_EVENT } from "./dev/fixtures";
import { useEpisode } from "./episode-store";
import { useWelcomeBack } from "./use-coming-back";

// Files in a worker share loaded modules, which keep the mocks they loaded with.
vi.hoisted(() => vi.resetModules());
afterAll(() => {
	vi.resetModules();
});

vi.mock("@clerk/expo", () => ({ useAuth: () => ({ userId: "user_1" }) }));
vi.mock("convex/react", () => ({
	useMutation: () => () => Promise.resolve(null),
	useQuery: () => undefined,
}));
vi.mock("expo-router/react-navigation", () => ({ useIsFocused: () => true }));
vi.mock("expo-web-browser", () => ({ openBrowserAsync: vi.fn() }));
vi.mock("posthog-react-native", () => ({
	usePostHog: () => ({ capture: vi.fn() }),
}));
vi.mock("@/lib/convex/use-full-context", () => ({
	useFullContext: () => null,
}));
vi.mock("@/lib/haptics", () => ({ playAffirmativePress: vi.fn() }));
vi.mock("@/lib/motion/use-effective-reduced-motion", () => ({
	useEffectiveReducedMotion: () => true,
}));
vi.mock("@/lib/navigation-gate", () => ({
	sendRoute: vi.fn(),
	useNavigationHeld: () => false,
}));

beforeEach(() => {
	useAppStore.setState({ pendingEventPrompt: null });
	useEpisode.setState({ items: { ...NO_ITEMS, event: FIXTURE_EVENT } });
});

const carried = (action: "back" | "write") => {
	const hook = renderHook(() => useWelcomeBack(), undefined);
	act(() => hook.result().actions[action]());
	hook.unmount();
	return useAppStore.getState().pendingEventPrompt;
};

describe("the month's question, carried to Reflect", () => {
	it("waits there once read, without being picked", () => {
		const waiting = carried("back");
		expect(waiting?.text).toBe(FIXTURE_EVENT.sessionPrompt);
		expect(waiting?.userId).toBe("user_1");
		expect(waiting?.pickedAt).toBeUndefined();
	});

	it("is picked when they choose to write to it", () => {
		expect(carried("write")?.pickedAt).toEqual(expect.any(Number));
	});
});
