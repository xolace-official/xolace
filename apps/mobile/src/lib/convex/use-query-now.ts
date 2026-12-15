import { useEffect, useState } from "react";
import { AppState } from "react-native";

export const MINUTE_MS = 60_000;
export const HOUR_MS = 3_600_000;

function localMidnight(at: number): number {
	const day = new Date(at);
	day.setHours(0, 0, 0, 0);
	return day.getTime();
}

/**
 * The instant to pass a query as `now`: `at` rounded down to `stepMs`, but
 * never before the device's local midnight, so an answer that turns over at
 * midnight (a "today") turns over on time whatever the step. A query can't
 * read the clock (Convex reruns it only when its rows change), so it takes
 * this, and its subscription changes only when the rounded value does.
 */
export function queryNow(stepMs: number, at = Date.now()): number {
	return Math.max(Math.floor(at / stepMs) * stepMs, localMidnight(at));
}

/** When `queryNow(stepMs)` next changes after `at`. */
export function nextQueryNow(stepMs: number, at = Date.now()): number {
	const nextStep = (Math.floor(at / stepMs) + 1) * stepMs;
	const midnight = new Date(at);
	midnight.setHours(24, 0, 0, 0);
	return Math.min(nextStep, midnight.getTime());
}

/**
 * `queryNow(stepMs)`, kept current: it moves at each step and at local
 * midnight while the app runs, and again when the app comes back to the
 * foreground (timers don't fire in the background).
 */
export function useQueryNow(stepMs: number): number {
	const [now, setNow] = useState(() => queryNow(stepMs));
	useEffect(() => {
		const timer = setTimeout(
			() => setNow(queryNow(stepMs)),
			// A beat past the boundary, so the new value is already the next one.
			nextQueryNow(stepMs) - Date.now() + 1000
		);
		const sub = AppState.addEventListener("change", (state) => {
			if (state === "active") {
				setNow(queryNow(stepMs));
			}
		});
		return () => {
			clearTimeout(timer);
			sub.remove();
		};
	}, [now, stepMs]);
	return now;
}
