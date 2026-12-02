import { describe, expect, it } from "vitest";

import { minuteOf } from "./use-minute-now";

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
