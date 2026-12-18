"use client";

import { api } from "@xolace/backend/api";
import { useConvexAuth, useQuery } from "convex/react";
import { useEffect, useRef, useState } from "react";

const HOUR_MS = 3_600_000;

const thisHour = () => Math.floor(Date.now() / HOUR_MS) * HOUR_MS;

/**
 * The hour now, kept current while the page is open and when it comes back
 * into view. A query can't read the clock (Convex reruns it only when its
 * rows change), so the month's minutes take this, and turn over with the
 * UTC month on time.
 */
function useHourNow(): number {
	const [now, setNow] = useState(thisHour);
	// biome-ignore lint/plugin/no-unreasoned-effect: an hourly timer plus a visibility listener that keep the hour current while the page is open
	useEffect(() => {
		let timer: ReturnType<typeof setTimeout>;
		// Re-armed on every fire, even when the hour hasn't moved (a timer that
		// fires early, or a clock set back), so it never stops ticking.
		const arm = () => {
			timer = setTimeout(
				() => {
					setNow(thisHour());
					arm();
				},
				thisHour() + HOUR_MS - Date.now() + 1000
			);
		};
		arm();
		const onVisible = () => {
			if (document.visibilityState === "visible") {
				setNow(thisHour());
				clearTimeout(timer);
				arm();
			}
		};
		document.addEventListener("visibilitychange", onVisible);
		return () => {
			clearTimeout(timer);
			document.removeEventListener("visibilitychange", onVisible);
		};
	}, []);
	return now;
}

/**
 * `admin.makeSettings.get`, skipped until Convex has the Clerk token (see
 * LibraryProvider). Each hour the query's `now` moves, and Convex answers a
 * new arg with `undefined` until it loads: the last answer is kept meanwhile,
 * so the Make alerts don't blink to "All clear".
 */
export function useMakeSettings() {
	const { isAuthenticated } = useConvexAuth();
	const now = useHourNow();
	const result = useQuery(
		api.admin.makeSettings.get,
		isAuthenticated ? { now } : "skip"
	);
	const last = useRef(result);
	if (result !== undefined || !isAuthenticated) {
		last.current = result;
	}
	return last.current;
}
