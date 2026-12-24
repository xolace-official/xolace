import type { ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { KEYBOARD_GAP } from "@/lib/keyboard/keyboard-lift-math";
import { useKeyboardShown } from "@/lib/keyboard/use-keyboard-shown";

// What iOS keeps between a form sheet's content and the keyboard under it.
const IOS_KEEPS = 28;

/**
 * The bottom of a `fitSheet` that takes text: `rest` with the keyboard down, and
 * `KEYBOARD_GAP` over it when up. The sheet itself moves with the keyboard: on iOS the
 * content reaches into the space it keeps; Android's is lifted by the keyboard less the
 * navigation bar, so the bottom inset hides under the keys.
 */
export function useSheetBottom(rest: number): ViewStyle {
	const insets = useSafeAreaInsets();
	if (!useKeyboardShown()) {
		return { paddingBottom: rest };
	}
	return process.env.EXPO_OS === "ios"
		? { marginBottom: KEYBOARD_GAP - IOS_KEEPS }
		: { paddingBottom: insets.bottom + KEYBOARD_GAP };
}
