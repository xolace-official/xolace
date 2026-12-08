import { describe, expect, it } from "vitest";
import { nextLocalMidnight, nextLocalTime } from "./widget-clock";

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
});

describe("nextLocalTime", () => {
	it("is tomorrow's once today's has passed, or is now", () => {
		expect(nextLocalTime(Date.UTC(2026, 0, 5, 18), "UTC", 18)).toBe(
			Date.UTC(2026, 0, 6, 18)
		);
		expect(nextLocalTime(Date.UTC(2026, 0, 5, 20), "UTC", 18)).toBe(
			Date.UTC(2026, 0, 6, 18)
		);
	});
});
