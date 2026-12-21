import { describe, expect, it } from "vitest";
import {
	clockText,
	leftMs,
	minutesParam,
	noticeSeconds,
	progress,
	startRun,
	timerStart,
} from "./timer-model";

describe("a kit timer run", () => {
	const run = startRun(10, 1000);

	it("ends its minutes after it starts, by the clock", () => {
		expect(run.endsAt).toBe(1000 + 10 * 60_000);
		expect(leftMs(run, 1000)).toBe(600_000);
		expect(leftMs(run, run.endsAt + 5000)).toBe(0);
	});

	it("rings its notice when the run ends, from whenever it is set", () => {
		expect(noticeSeconds(run, 1000)).toBe(600);
		expect(noticeSeconds(run, 1000 + 59_500)).toBe(541);
		expect(noticeSeconds(run, run.endsAt + 1)).toBe(0);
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

	it("takes only a whole 1 to 120 minutes from a route", () => {
		expect(minutesParam("25")).toBe(25);
		expect(minutesParam("120")).toBe(120);
		expect(minutesParam("121")).toBeNull();
		expect(minutesParam("2.5")).toBeNull();
		expect(minutesParam("0")).toBeNull();
		expect(minutesParam(undefined)).toBeNull();
		expect(minutesParam("abc")).toBeNull();
	});
});

describe("starting a kit timer", () => {
	const passed = { minutes: 25, name: "Ten minutes away" };
	const read = { minutes: 10, name: "Ten minutes away" };

	it("runs at once from what the kit page passed, offline or before the read", () => {
		expect(timerStart(passed, undefined)).toEqual({ phase: "run", ...passed });
		expect(timerStart(passed, read)).toEqual({ phase: "run", ...passed });
	});

	it("waits for the read when nothing was passed", () => {
		expect(timerStart(null, undefined)).toEqual({ phase: "loading" });
		expect(timerStart(null, read)).toEqual({ phase: "run", ...read });
	});

	it("closes once the read says kits are off or the item isn't theirs", () => {
		expect(timerStart(passed, null)).toEqual({ phase: "closed" });
		expect(timerStart(null, null)).toEqual({ phase: "closed" });
	});
});
