import { useEffect, useState } from "react";
import { AppState } from "react-native";

const HOUR_MS = 3_600_000;
const utcClock = () => {
	const hour = Math.floor(Date.now() / HOUR_MS);
	return { day: Math.floor(hour / 24), hour };
};

export function useUtcDay() {
	const [clock, setClock] = useState(utcClock);

	// biome-ignore lint/plugin/no-unreasoned-effect: an AppState listener that rereads the clock on return.
	useEffect(() => {
		const sub = AppState.addEventListener("change", (state) => {
			if (state === "active") {
				setClock(utcClock());
			}
		});
		return () => sub.remove();
	}, []);

	return clock;
}
