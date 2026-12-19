import { useEffect, useState } from "react";
import { AppState } from "react-native";

export function useAppActive(): boolean {
	const [active, setActive] = useState(AppState.currentState === "active");
	// biome-ignore lint/plugin/no-unreasoned-effect: subscribes to AppState for whether the app is in front.
	useEffect(() => {
		const sub = AppState.addEventListener("change", (s) =>
			setActive(s === "active")
		);
		return () => sub.remove();
	}, []);
	return active;
}
