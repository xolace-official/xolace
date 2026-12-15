"use client";

import { api } from "@xolace/backend/api";
import { useConvexAuth, useQuery } from "convex/react";
import { useEffect, useState } from "react";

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
	useEffect(() => {
		const timer = setTimeout(
			() => setNow(thisHour()),
			now + HOUR_MS - Date.now() + 1000
		);
		const onVisible = () => {
			if (document.visibilityState === "visible") {
				setNow(thisHour());
			}
		};
		document.addEventListener("visibilitychange", onVisible);
		return () => {
			clearTimeout(timer);
			document.removeEventListener("visibilitychange", onVisible);
		};
	}, [now]);
	return now;
}

/** `admin.makeSettings.get`, skipped until Convex has the Clerk token (see LibraryProvider). */
export function useMakeSettings() {
	const { isAuthenticated } = useConvexAuth();
	const now = useHourNow();
	return useQuery(
		api.admin.makeSettings.get,
		isAuthenticated ? { now } : "skip"
	);
}
