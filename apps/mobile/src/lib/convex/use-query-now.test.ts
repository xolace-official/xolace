import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import {
	HOUR_MS,
	MINUTE_MS,
	nextQueryNow,
	queryNow,
	useQueryNow,
} from "./use-query-now";

vi.mock("react-native", () => ({
	AppState: { addEventListener: () => ({ remove: () => undefined }) },
}));

/** The device's local time on 15 Dec 2026 (month 11), whatever its zone. */
const local = (hours: number, minutes = 0, seconds = 0) =>
	new Date(2026, 11, 15, hours, minutes, seconds).getTime();
const MIDNIGHT = local(0);
const NEXT_MIDNIGHT = new Date(2026, 11, 16).getTime();

describe("queryNow", () => {
	it("rounds down to the step within a day", () => {
		const at = local(14, 37, 12);
		expect(queryNow(MINUTE_MS, at)).toBe(local(14, 37));
		expect(queryNow(HOUR_MS, at) % HOUR_MS).toBe(0);
		expect(queryNow(HOUR_MS, at)).toBeLessThanOrEqual(at);
		expect(at - queryNow(HOUR_MS, at)).toBeLessThan(HOUR_MS);
	});

	it("turns over at local midnight, never before it, whatever the step", () => {
		const late = queryNow(HOUR_MS, NEXT_MIDNIGHT - 30 * 1000);
		const early = queryNow(HOUR_MS, NEXT_MIDNIGHT + 30 * 1000);
		// A day's worth of step still lands on today's midnight, not before.
		expect(queryNow(24 * HOUR_MS, local(9))).toBeGreaterThanOrEqual(MIDNIGHT);
		expect(late).toBeLessThan(NEXT_MIDNIGHT);
		expect(early).toBeGreaterThanOrEqual(NEXT_MIDNIGHT);
		expect(new Date(early).getDate()).toBe(16);
	});

	it("next changes at the next step or local midnight, whichever is sooner", () => {
		const at = local(14, 37);
		const next = nextQueryNow(HOUR_MS, at);
		expect(next).toBeGreaterThan(at);
		expect(next - at).toBeLessThanOrEqual(HOUR_MS);
		expect(queryNow(HOUR_MS, next)).not.toBe(queryNow(HOUR_MS, at));
		expect(nextQueryNow(24 * HOUR_MS, local(23, 30))).toBeLessThanOrEqual(
			NEXT_MIDNIGHT
		);
		expect(
			queryNow(24 * HOUR_MS, nextQueryNow(24 * HOUR_MS, local(23, 30)))
		).toBeGreaterThanOrEqual(NEXT_MIDNIGHT);
	});
});

describe("useQueryNow", () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it("keeps ticking after the clock is set back while it waits", () => {
		vi.useFakeTimers();
		vi.setSystemTime(local(14, 10));
		const hook = renderHook(() => useQueryNow(HOUR_MS), undefined);
		expect(hook.result()).toBe(queryNow(HOUR_MS, local(14, 10)));

		// The clock goes back 20 minutes; the timer for 15:00 fires at 14:40,
		// still in the 14:00 hour.
		vi.setSystemTime(local(13, 50));
		act(() => {
			vi.advanceTimersByTime(50 * MINUTE_MS + 1000);
		});
		expect(hook.result()).toBe(queryNow(HOUR_MS, local(14, 40)));

		act(() => {
			vi.advanceTimersByTime(20 * MINUTE_MS + 1000);
		});
		expect(hook.result()).toBe(queryNow(HOUR_MS, local(15, 1)));
		hook.unmount();
	});
});
