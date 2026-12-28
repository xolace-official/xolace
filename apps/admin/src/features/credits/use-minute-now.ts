"use client";

import { useEffect, useState } from "react";

const MINUTE_MS = 60_000;

/** `ms` rounded down to its minute. */
export const minuteOf = (ms: number) => ms - (ms % MINUTE_MS);

/** `ms` rounded down to its hour. */
export const hourOf = (ms: number) => ms - (ms % (60 * MINUTE_MS));

/** The first moment of `ms`'s UTC month. */
export function utcMonthStart(ms: number) {
	const at = new Date(ms);
	return Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1);
}

const DAY_MS = 24 * 60 * MINUTE_MS;

/** The first moment of `ms`'s UTC day. */
export const utcDayStart = (ms: number) => ms - (ms % DAY_MS);

/**
 * The time, to the minute, for a query that takes `now` as an argument:
 * it moves on each minute and when the page is seen again, so an open page
 * follows a refill coming due or a new UTC month, and stays the same value
 * in between, so the query isn't re-subscribed on every render.
 */
export function useMinuteNow() {
	const [now, setNow] = useState(() => minuteOf(Date.now()));
	// biome-ignore lint/plugin/no-unreasoned-effect: a minute timer plus visibility and focus listeners that move the clock while the page is open
	useEffect(() => {
		const tick = () => setNow(minuteOf(Date.now()));
		const timer = setInterval(tick, MINUTE_MS);
		const onVisible = () => {
			if (document.visibilityState === "visible") {
				tick();
			}
		};
		document.addEventListener("visibilitychange", onVisible);
		window.addEventListener("focus", tick);
		return () => {
			clearInterval(timer);
			document.removeEventListener("visibilitychange", onVisible);
			window.removeEventListener("focus", tick);
		};
	}, []);
	return now;
}
