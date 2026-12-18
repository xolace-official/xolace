import { api } from "@xolace/backend/convex/_generated/api";
import { useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { AppState } from "react-native";
import { HOUR_MS, useQueryNow } from "@/lib/convex/use-query-now";

function localDay(): string {
	const now = new Date();
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** The device's local day ("YYYY-MM-DD"), turning over at its midnight. */
function useLocalDay(): string {
	const [day, setDay] = useState(localDay);
	// biome-ignore lint/correctness/useExhaustiveDependencies: day is the trigger: each new day schedules the next midnight's timer.
	// biome-ignore lint/plugin/no-unreasoned-effect: a midnight timer and an AppState listener for the local day.
	useEffect(() => {
		const next = new Date();
		next.setHours(24, 0, 1, 0);
		const timer = setTimeout(
			() => setDay(localDay()),
			next.getTime() - Date.now()
		);
		const sub = AppState.addEventListener("change", (state) => {
			if (state === "active") {
				setDay(localDay());
			}
		});
		return () => {
			clearTimeout(timer);
			sub.remove();
		};
	}, [day]);
	return day;
}

export function useFullContext(skip = false) {
	const day = useLocalDay();
	// Hourly, not daily: the streak's day is in the stored timezone, and a day's
	// step lands on the device's midnight, which can be yesterday there.
	const now = useQueryNow(HOUR_MS);
	const result = useQuery(
		api.users.getFullContext,
		skip ? "skip" : { day, now }
	);
	const [held, setHeld] = useState(result);
	const next = skip ? undefined : (result ?? held);
	if (next !== held) {
		setHeld(next);
	}
	return next;
}
