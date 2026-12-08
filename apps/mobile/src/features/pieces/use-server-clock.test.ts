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
import { CLOCK_MAX_ROUND_TRIP_MS, clockRetryIn } from "./server-clock";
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

/** Clears the offset kept at module level, as coming to the front does. */
const forgetOffset = () => {
	const hook = mount(false);
	toFront();
	hook.unmount();
};

describe("useServerClock", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		forgetOffset();
		clock.mockReset();
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it("asks nothing more once it's unmounted or no longer needed", async () => {
		clock.mockRejectedValue(new Error("no"));
		const gone = mount(true);
		await wait(0);
		gone.unmount();
		const idle = mount(true);
		await wait(0);
		idle.rerender(false);
		expect(clock).toHaveBeenCalledTimes(2);

		await wait(clockRetryIn(0) * 10);
		expect(clock).toHaveBeenCalledTimes(2);
		idle.unmount();
	});

	it("asks again after a trip that fails or is too slow, until one tells", async () => {
		const TWO_MIN = 120_000;
		clock
			.mockRejectedValueOnce(new Error("no"))
			.mockImplementationOnce(async () => {
				await new Promise((r) => setTimeout(r, CLOCK_MAX_ROUND_TRIP_MS + 1));
				return Date.now() + TWO_MIN;
			})
			.mockImplementationOnce(async () => Date.now() + TWO_MIN);
		const hook = mount(true);
		await wait(0);
		expect(clock).toHaveBeenCalledTimes(1);

		await wait(clockRetryIn(0) - 1);
		expect(clock).toHaveBeenCalledTimes(1);
		await wait(1);
		expect(clock).toHaveBeenCalledTimes(2);

		await wait(CLOCK_MAX_ROUND_TRIP_MS + 1);
		expect(hook.result()).toBeNull();
		await wait(clockRetryIn(1));
		expect(clock).toHaveBeenCalledTimes(3);
		expect(hook.result()).toBe(TWO_MIN);
		expect(knownOffset()).toBe(TWO_MIN);

		await wait(clockRetryIn(2) * 10);
		expect(clock).toHaveBeenCalledTimes(3);
		hook.unmount();
	});

	it("forgets the offset when the app comes back to the front, and asks again", async () => {
		const TWO_MIN = 120_000;
		clock.mockImplementation(async () => Date.now() + TWO_MIN);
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
