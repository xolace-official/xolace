import { beforeEach, describe, expect, it } from "vitest";
import {
	clearSlept,
	endOfTrack,
	pickSleep,
	resetSleepTimer,
	SLEEP_OFF,
	setSleepTimer,
	sleepTimer,
	tickSleep,
} from "./sleep-timer";

function run(start: ReturnType<typeof pickSleep>, n: number) {
	let t = start;
	let paused = 0;
	for (let i = 0; i < n; i++) {
		const step = tickSleep(t, 1);
		t = step.next;
		paused += step.pause ? 1 : 0;
	}
	return { paused, t };
}

describe("the tick to 0", () => {
	it("pauses exactly once, at 0, and clears the timer", () => {
		const { t, paused } = run(pickSleep(15), 900);
		expect(paused).toBe(1);
		expect(t).toEqual({ choice: "off", left: 0, slept: true });
	});
});

describe("real time", () => {
	it("ends on time when a long-delayed fire overshoots 0", () => {
		const step = tickSleep({ ...pickSleep(15), left: 3 }, 30);
		expect(step).toEqual({
			next: { choice: "off", left: 0, slept: true },
			pause: true,
		});
	});
});

describe("End of track", () => {
	it("clears at the natural end and says the timer paused it", () => {
		expect(endOfTrack(pickSleep("end"))).toEqual({
			choice: "off",
			left: 0,
			slept: true,
		});
	});
});

describe("the store", () => {
	beforeEach(resetSleepTimer);

	it("clears Paused by on the next play, and stopping clears the timer", () => {
		setSleepTimer({ choice: "off", left: 0, slept: true });
		clearSlept();
		expect(sleepTimer().slept).toBe(false);
		setSleepTimer(pickSleep(45));
		resetSleepTimer();
		expect(sleepTimer()).toEqual(SLEEP_OFF);
	});
});
