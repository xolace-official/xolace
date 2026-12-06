/**
 * Asking Xolace's clock again (#1009). Failure modes: a trip too slow to
 * tell, or one that fails, is the only one made, so the offset stays
 * unknown for the whole run; a hook that's gone, or no longer needs it,
 * keeps asking.
 */
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import { CLOCK_MAX_ROUND_TRIP_MS, clockRetryIn } from "./server-clock";
import { knownOffset, useServerClock } from "./use-server-clock";

const clock = vi.hoisted(() => vi.fn<() => Promise<number>>());
vi.mock("convex/react", () => ({ useMutation: () => clock }));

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
});
