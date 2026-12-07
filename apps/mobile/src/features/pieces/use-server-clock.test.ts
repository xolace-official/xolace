/**
 * Asking Xolace's clock again (#1009). Failure modes: a trip too slow to
 * tell, or one that fails, is the only one made, so the offset stays
 * unknown for the whole run; a hook that's gone, or no longer needs it,
 * keeps asking; an offset told before the phone's clock was set is still
 * used once the app is back in front.
 */
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import { knownOffset, useServerClock } from "./use-server-clock";

type Listener = (state: string) => void;
const appState = vi.hoisted(() => ({ listeners: new Set<Listener>() }));
vi.mock("react-native", () => ({
	AppState: {
		addEventListener: (_: string, listener: Listener) => {
			appState.listeners.add(listener);
			return { remove: () => appState.listeners.delete(listener) };
		},
	},
}));

const clock = vi.hoisted(() => vi.fn<() => Promise<number>>());
vi.mock("convex/react", () => ({ useMutation: () => clock }));

/** The app leaves the front and comes back, as after setting the clock. */
const toFront = () =>
	act(() => {
		for (const listener of appState.listeners) {
			listener("background");
			listener("active");
		}
	});

/** Lets a settled trip's handlers run, then moves the clock on `ms`. */
const wait = (ms: number) =>
	act(async () => {
		await vi.advanceTimersByTimeAsync(ms);
	});

const mount = (needed: boolean) =>
	renderHook((n: boolean) => useServerClock("reachable", n), needed);

// In this order: the offset, once told, is kept for the run.
describe("useServerClock", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		clock.mockReset();
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it("forgets the offset when the app comes back to the front, and asks again", async () => {
		const TWO_MIN = 120_000;
		clock.mockResolvedValueOnce(Date.now() + TWO_MIN);
		const hook = mount(true);
		await wait(0);
		expect(hook.result()).toBe(TWO_MIN);
		clock.mockClear();

		// The phone's clock was set 10 minutes on while the app was away.
		clock.mockImplementation(async () => Date.now() - 480_000);
		toFront();
		expect(hook.result()).toBeNull();
		expect(knownOffset()).toBeNull();

		await wait(0);
		expect(clock).toHaveBeenCalledTimes(1);
		expect(hook.result()).toBe(-480_000);
		expect(knownOffset()).toBe(-480_000);
		hook.unmount();
		expect(appState.listeners.size).toBe(0);
	});
});
