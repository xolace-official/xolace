import { describe, expect, it } from "vitest";
import { localHour, nextLocalMidnight, nextLocalTime } from "./widget-clock";

/** Monday 5 January 2026, noon UTC. */
const NOON_UTC = Date.UTC(2026, 0, 5, 12);
const NY = "America/New_York";

describe("nextLocalMidnight", () => {
	it("lands on midnight across the spring-forward day", () => {
		// 12:00 EDT on Sunday 8 March 2026, the day clocks went forward.
		expect(nextLocalMidnight(Date.UTC(2026, 2, 8, 16), NY)).toBe(
			Date.UTC(2026, 2, 9, 4)
		);
		// 12:00 EST on Saturday 7 March: the next midnight is still EST.
		expect(nextLocalMidnight(Date.UTC(2026, 2, 7, 17), NY)).toBe(
			Date.UTC(2026, 2, 8, 5)
		);
	});

	it("lands on midnight across the fall-back day", () => {
		// 12:00 EDT on Saturday 31 October: midnight is still EDT.
		expect(nextLocalMidnight(Date.UTC(2026, 9, 31, 16), NY)).toBe(
			Date.UTC(2026, 10, 1, 4)
		);
		// 12:00 EST on Sunday 1 November, the day clocks went back.
		expect(nextLocalMidnight(Date.UTC(2026, 10, 1, 17), NY)).toBe(
			Date.UTC(2026, 10, 2, 5)
		);
	});

	it("starts the day at the jump where the clocks skip midnight", () => {
		// Chile springs forward at 00:00 on Sunday 6 September 2026: the day
		// begins at 01:00 -03, 04:00 UTC. Noon on the 5th is 16:00 UTC.
		expect(
			nextLocalMidnight(Date.UTC(2026, 8, 5, 16), "America/Santiago")
		).toBe(Date.UTC(2026, 8, 6, 4));
		// Cuba springs forward at 00:00 on Sunday 8 March 2026 (-05 to -04).
		expect(nextLocalMidnight(Date.UTC(2026, 2, 7, 17), "America/Havana")).toBe(
			Date.UTC(2026, 2, 8, 5)
		);
	});

	it("treats an unknown timezone as UTC", () => {
		expect(nextLocalMidnight(NOON_UTC, "Not/AZone")).toBe(Date.UTC(2026, 0, 6));
	});
});

describe("nextLocalTime", () => {
	it("is today's 18:00 while it's still ahead", () => {
		expect(nextLocalTime(NOON_UTC, "UTC", 18)).toBe(Date.UTC(2026, 0, 5, 18));
	});

	it("is tomorrow's once today's has passed, or is now", () => {
		expect(nextLocalTime(Date.UTC(2026, 0, 5, 18), "UTC", 18)).toBe(
			Date.UTC(2026, 0, 6, 18)
		);
		expect(nextLocalTime(Date.UTC(2026, 0, 5, 20), "UTC", 18)).toBe(
			Date.UTC(2026, 0, 6, 18)
		);
	});

	it("lands on 18:00 local after the clocks change overnight", () => {
		// 23:00 EST on Saturday 7 March; by 18:00 Sunday it's EDT.
		expect(nextLocalTime(Date.UTC(2026, 2, 8, 4), NY, 18)).toBe(
			Date.UTC(2026, 2, 8, 22)
		);
		// 23:00 EDT on Saturday 31 October; by 18:00 Sunday it's EST.
		expect(nextLocalTime(Date.UTC(2026, 10, 1, 3), NY, 18)).toBe(
			Date.UTC(2026, 10, 1, 23)
		);
	});
});

describe("localHour", () => {
	it("reads the user's wall clock, not UTC's", () => {
		expect(localHour(NOON_UTC, "UTC")).toBe(12);
		expect(localHour(NOON_UTC, "Asia/Tokyo")).toBe(21);
		expect(localHour(NOON_UTC, "Not/AZone")).toBe(12);
	});
});
