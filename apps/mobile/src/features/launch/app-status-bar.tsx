import { StatusBar } from "expo-status-bar";
import { Platform, useColorScheme } from "react-native";
import { useScheme } from "@/design/scheme";
import { useAppStore } from "@/store/store";
import { useLaunch } from "./launch-store";

/**
 * The status bar under every screen: dark icons on a light theme, light on a dark one. With
 * nothing mounted, React Native asks for "default". Android draws that white whatever the
 * background, and iOS goes by the phone's own light or dark, not by the theme picked in
 * Appearance or the night theme. The root layout mounts it first, so a screen's own `StatusBar`,
 * mounted later, still wins.
 */
export function AppStatusBar() {
	const theme = useScheme();
	const phone = useColorScheme();
	const followsPhone = useAppStore(
		(s) => s.theme === "system" && s.colorThemeId === "default"
	);
	const cover = useLaunch((s) => (s.phase === "cover" ? s.scheme : null));
	const shown = cover ?? theme;
	// Left to iOS where the two agree: before iOS 26 it also turns its own icons white over the
	// black above a sheet, and never the ones asked for by name. Only an app that follows the
	// phone is told what the phone is set to.
	if (Platform.OS === "ios" && followsPhone && phone === shown) {
		return null;
	}
	return <StatusBar style={shown === "dark" ? "light" : "dark"} />;
}
