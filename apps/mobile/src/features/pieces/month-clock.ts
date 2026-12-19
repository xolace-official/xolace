import { useEffect, useState } from "react";

/** setTimeout's longest wait (~24.8 days); a month can be longer. */
const MAX_WAIT_MS = 2 ** 31 - 1;

/** How long a timer waits for the next UTC month, capped at what it can wait. */
function msToNextUtcMonth(now: number) {
	const date = new Date(now);
	const next = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
	return Math.min(next - now, MAX_WAIT_MS);
}

/**
 * A clock for Make's paused state (#1003): the time it was read, read again
 * when the UTC month turns. The ceiling counts a UTC month, and a query isn't
 * re-run as time passes, so the composer asks again with the new month.
 */
export function useUtcMonthNow() {
	const [now, setNow] = useState(Date.now);
	// biome-ignore lint/plugin/no-unreasoned-effect: a timer that ticks the clock over at the next UTC month.
	useEffect(() => {
		const id = setTimeout(() => setNow(Date.now()), msToNextUtcMonth(now));
		return () => clearTimeout(id);
	}, [now]);
	return now;
}
