import { useEffect, useState } from "react";
import { AppState } from "react-native";

export const MINUTE_MS = 60_000;
export const HOUR_MS = 3_600_000;
export const DAY_MS = 86_400_000;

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

/**
 * `useQueryNow(DAY_MS)` held to the start of its UTC day: for a paginated
 * query that buckets by the UTC day, whose `now` must not change between
 * pages, so it moves only when the server's day does.
 */
export function useQueryUtcDay(): number {
	const now = useQueryNow(DAY_MS);
	return Math.floor(now / DAY_MS) * DAY_MS;
}

/** When `queryNow(stepMs)` next changes after `at`. */
function nextQueryNow(stepMs: number, at = Date.now()): number {
	const nextStep = (Math.floor(at / stepMs) + 1) * stepMs;
	const midnight = new Date(at);
	midnight.setHours(24, 0, 0, 0);
	return Math.min(nextStep, midnight.getTime());
}

/**
 * `queryNow(stepMs)`, kept current: it moves at each step and at local
 * midnight while the app runs, and again when the app comes back to the
 * foreground. In the background it stays put, so nothing is asked again there.
 */
export function useQueryNow(stepMs: number): number {
	const [now, setNow] = useState(() => queryNow(stepMs));
	// biome-ignore lint/plugin/no-unreasoned-effect: a self-rearming timer for the next query-time boundary.
	useEffect(() => {
		let timer: ReturnType<typeof setTimeout>;
		// Re-armed on every fire, even when the value hasn't moved (a timer that
		// fires early, or a clock set back), so it never stops ticking.
		const arm = () => {
			timer = setTimeout(
				() => {
					// Still runs there on iOS while audio plays, when nobody is looking.
					if (AppState.currentState !== "background") {
						setNow(queryNow(stepMs));
					}
					arm();
				},
				// A beat past the boundary, so the new value is already the next one.
				nextQueryNow(stepMs) - Date.now() + 1000
			);
		};
		arm();
		const sub = AppState.addEventListener("change", (state) => {
			if (state === "active") {
				setNow(queryNow(stepMs));
				clearTimeout(timer);
				arm();
			}
		});
		return () => {
			clearTimeout(timer);
			sub.remove();
		};
	}, [stepMs]);
	return now;
}
