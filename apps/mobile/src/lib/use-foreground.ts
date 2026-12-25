import { useSyncExternalStore } from "react";
import { AppState } from "react-native";

const subscribe = (onChange: () => void) => {
	const sub = AppState.addEventListener("change", onChange);
	return () => sub.remove();
};
const isForeground = () => AppState.currentState === "active";

/** Whether the app is in front: not in the background, nor under a call or the app switcher. */
export const useForeground = () =>
	useSyncExternalStore(subscribe, isForeground);
