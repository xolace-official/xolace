import { KIT_TIMER_MINUTES } from "@xolace/backend/shared";
/**
 * A kit's timer item running (#1235), by the wall clock: it ends at a time,
 * not after so many ticks, so a phone that slept through it still ends on
 * time. Pure: no React, no timers.
 */

export interface TimerRun {
	endsAt: number;
	minutes: number;
}

const MINUTE_MS = 60_000;

export const startRun = (minutes: number, now: number): TimerRun => ({
	endsAt: now + minutes * MINUTE_MS,
	minutes,
});

/** What's left of the run, never below zero. */
export const leftMs = (run: TimerRun, now: number): number =>
	Math.max(0, run.endsAt - now);

/** How far through the run is, from 0 to 1, for the ring. */
export const progress = (run: TimerRun, now: number): number =>
	1 - leftMs(run, now) / (run.minutes * MINUTE_MS);

/** The whole seconds until the run ends, for its end notice; 0 once it has. */
export const noticeSeconds = (run: TimerRun, now: number): number =>
	Math.ceil(leftMs(run, now) / 1000);

/** "9:59" for what's left of a timer, never below "0:00". */
export function clockText(left: number): string {
	const seconds = Math.max(0, Math.ceil(left / 1000));
	const m = Math.floor(seconds / 60);
	const s = seconds % 60;
	return `${m}:${s.toString().padStart(2, "0")}`;
}

/** The minutes a route param carries, or null outside the range `kits.install.setTimer` allows. */
export function minutesParam(raw: string | undefined): number | null {
	const minutes = Number(raw);
	return Number.isInteger(minutes) &&
		minutes >= KIT_TIMER_MINUTES.min &&
		minutes <= KIT_TIMER_MINUTES.max
		? minutes
		: null;
}

interface TimerStart {
	minutes: number;
	name: string;
}

/**
 * What the timer screen does with what the kit page passed and the server's
 * read (`undefined` while loading, offline included; `null` for kits off, a
 * copy or item not theirs, or no timer): it runs from what was passed without
 * waiting, so it works offline, and closes once the read says no.
 */
export function timerStart(
	passed: TimerStart | null,
	read: TimerStart | null | undefined
):
	| { phase: "closed" }
	| { phase: "loading" }
	| ({ phase: "run" } & TimerStart) {
	if (read === null) {
		return { phase: "closed" };
	}
	const from = passed ?? read;
	return from ? { phase: "run", ...from } : { phase: "loading" };
}
