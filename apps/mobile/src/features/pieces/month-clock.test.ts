import { describe, expect, it } from "vitest";
import { msToNextUtcMonth } from "./month-clock";

const DAY_MS = 24 * 60 * 60 * 1000;
/** The longest a timer may wait before it re-checks (setTimeout's ceiling is ~24.8 days). */
const WAIT_CAP_MS = 2 ** 31 - 1;

describe("msToNextUtcMonth (#1003)", () => {
	it("waits until the first moment of the next UTC month", () => {
		const now = Date.UTC(2026, 9, 31, 23, 50);
		expect(msToNextUtcMonth(now)).toBe(10 * 60 * 1000);
	});

	it("turns December into January", () => {
		const now = Date.UTC(2026, 11, 31, 23, 59, 59);
		expect(msToNextUtcMonth(now)).toBe(1000);
	});

	it("never asks a timer to wait longer than it can", () => {
		const now = Date.UTC(2026, 0, 1, 0, 0, 0);
		expect(msToNextUtcMonth(now)).toBe(WAIT_CAP_MS);
		expect(WAIT_CAP_MS).toBeLessThan(31 * DAY_MS);
	});
});
