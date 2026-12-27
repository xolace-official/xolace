import { useIsFocused } from "expo-router/react-navigation";
import { useEffect } from "react";
import { BackHandler } from "react-native";
import { KeyboardEvents } from "react-native-keyboard-controller";
import { useAppActive } from "@/components/shared/use-app-active";

/**
 * Closes what floats over the thread: on Android's back, once the keyboard goes (Android's first
 * back is for that), and as they leave the screen or the app.
 */
export function useClosing(close: () => void) {
	const active = useAppActive();
	const here = useIsFocused() && active;
	// biome-ignore lint/plugin/no-unreasoned-effect: closes it as the app or the screen goes behind another.
	useEffect(() => {
		if (!here) {
			close();
		}
	}, [close, here]);
	// biome-ignore lint/plugin/no-unreasoned-effect: listens to Android's back and to the keyboard while it is open.
	useEffect(() => {
		const back = BackHandler.addEventListener("hardwareBackPress", () => {
			close();
			return true;
		});
		const keyboard = KeyboardEvents.addListener("keyboardDidHide", close);
		return () => {
			back.remove();
			keyboard.remove();
		};
	}, [close]);
}
