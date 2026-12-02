import { describe, expect, it } from "vitest";

import { minuteOf, utcMonthStart } from "./use-minute-now";

const MINUTE = 60_000;

describe("minuteOf", () => {
	it("rounds down to the minute, so the query's args stay stable within one", () => {
		const start = Date.UTC(2026, 11, 1, 0, 0);
		expect(minuteOf(start)).toBe(start);
		expect(minuteOf(start + 59_999)).toBe(start);
		expect(minuteOf(start + MINUTE)).toBe(start + MINUTE);
	});

	it("crosses a UTC month boundary within a minute of it", () => {
		const lastMinute = Date.UTC(2026, 10, 30, 23, 59, 30);
		expect(new Date(minuteOf(lastMinute)).getUTCMonth()).toBe(10);
		expect(new Date(minuteOf(lastMinute + MINUTE)).getUTCMonth()).toBe(11);
	});
});

describe("utcMonthStart", () => {
	it("is the same all month, so the usage query isn't re-subscribed each minute", () => {
		const first = Date.UTC(2026, 11, 1);
		expect(utcMonthStart(first)).toBe(first);
		expect(utcMonthStart(Date.UTC(2026, 11, 17, 9, 41))).toBe(first);
		expect(utcMonthStart(Date.UTC(2026, 11, 31, 23, 59, 59))).toBe(first);
	});

	it("moves on at the UTC month boundary", () => {
		expect(utcMonthStart(Date.UTC(2027, 0, 1))).toBe(Date.UTC(2027, 0, 1));
	});
});
