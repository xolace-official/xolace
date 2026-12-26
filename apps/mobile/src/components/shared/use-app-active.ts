import { useSyncExternalStore } from "react";
import { AppState } from "react-native";

const subscribe = (onChange: () => void) => {
	const sub = AppState.addEventListener("change", onChange);
	return () => sub.remove();
};
const isActive = () => AppState.currentState === "active";

/** Whether the app is in front. Checks again once it listens, so no change is missed between. */
export const useAppActive = (): boolean =>
	useSyncExternalStore(subscribe, isActive);
