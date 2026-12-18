import { useEffect } from "react";
import { AppState, Keyboard, Platform } from "react-native";

/**
 * While covered, the keyboard beneath closes: when the cover goes up, and on every return
 * to the app, since iOS keeps its keyboard window above the overlay. With the lock on, iOS
 * also closes it as the app goes inactive: the keyboard and its suggestions draw above the
 * app switcher's blur. Only the keyboard closes; what was typed stays. Lock off: untouched.
 */
export function useKeyboardAway({
	covered,
	on,
}: {
	covered: boolean;
	on: boolean;
}) {
	// biome-ignore lint/plugin/no-unreasoned-effect: dismisses the keyboard while the lock covers the app, and on iOS when it goes inactive (AppState).
	useEffect(() => {
		const awayOnInactive = on && Platform.OS === "ios";
		if (!(covered || awayOnInactive)) {
			return;
		}
		if (covered) {
			Keyboard.dismiss();
		}
		const changes = AppState.addEventListener("change", (next) => {
			if (
				(covered && next === "active") ||
				(awayOnInactive && next === "inactive")
			) {
				Keyboard.dismiss();
			}
		});
		return () => changes.remove();
	}, [covered, on]);
}
