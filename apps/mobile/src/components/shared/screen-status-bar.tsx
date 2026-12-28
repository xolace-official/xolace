import { useIsFocused, usePathname } from "expo-router";
import { StatusBar, type StatusBarProps } from "expo-status-bar";
import { Platform } from "react-native";

/**
 * The status bar of a screen whose colour isn't the theme's. A screen stays mounted under the
 * one it opens, and on Android its bar would stay too: white icons on light crisis help. So
 * there it holds only while the screen is in front, or under `sheet`, the path of a sheet that
 * leaves its top in view.
 */
export function ScreenStatusBar({
	sheet,
	...bar
}: StatusBarProps & { sheet?: string }) {
	const focused = useIsFocused();
	const path = usePathname();
	if (Platform.OS === "android" && !focused && path !== sheet) {
		return null;
	}
	return <StatusBar {...bar} />;
}
