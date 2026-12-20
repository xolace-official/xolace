import { describe, expect, it } from "vitest";
import {
	clockText,
	leftMs,
	minutesParam,
	progress,
	startRun,
} from "./timer-model";

describe("a kit timer run", () => {
	const run = startRun(10, 1000);

	it("ends its minutes after it starts, by the clock", () => {
		expect(run.endsAt).toBe(1000 + 10 * 60_000);
		expect(leftMs(run, 1000)).toBe(600_000);
		expect(leftMs(run, run.endsAt + 5000)).toBe(0);
	});

	it("goes from 0 to 1 through the run", () => {
		expect(progress(run, 1000)).toBe(0);
		expect(progress(run, 1000 + 300_000)).toBeCloseTo(0.5);
		expect(progress(run, run.endsAt + 1)).toBe(1);
	});

	it("reads what's left as m:ss, rounding a part second up", () => {
		expect(clockText(600_000)).toBe("10:00");
		expect(clockText(59_001)).toBe("1:00");
		expect(clockText(9000)).toBe("0:09");
		expect(clockText(-5)).toBe("0:00");
	});

	it("takes only whole, positive minutes from a route", () => {
		expect(minutesParam("25")).toBe(25);
		expect(minutesParam("2.5")).toBeNull();
		expect(minutesParam("0")).toBeNull();
		expect(minutesParam(undefined)).toBeNull();
		expect(minutesParam("abc")).toBeNull();
	});
});
