import { useEffect, useState } from "react";
import { AppState } from "react-native";
import { useSessionMode } from "@/context/session-mode-context";
import { type DayPhase, nextWakeHour, todayPhase } from "@/lib/day-phase";

export function useLocalNow(): Date {
	const [now, setNow] = useState(() => new Date());
	// biome-ignore lint/plugin/no-unreasoned-effect: a timer for the next wake hour, and an AppState listener that rereads the clock on return (timers don't fire in the background).
	useEffect(() => {
		const next = new Date(now);
		next.setHours(nextWakeHour(now.getHours()), 0, 1, 0);
		const id = setTimeout(
			() => setNow(new Date()),
			next.getTime() - now.getTime()
		);
		const sub = AppState.addEventListener("change", (state) => {
			if (state === "active") {
				setNow(new Date());
			}
		});
		return () => {
			clearTimeout(id);
			sub.remove();
		};
	}, [now]);
	return now;
}

export function useTodayPhase(): DayPhase {
	const { isNight } = useSessionMode();
	return todayPhase(useLocalNow().getHours(), isNight);
}
