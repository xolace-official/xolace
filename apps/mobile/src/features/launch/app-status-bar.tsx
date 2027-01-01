import { Platform, StatusBar, useColorScheme } from "react-native";
import { useScheme } from "@/design/scheme";
import { useAppStore } from "@/store/store";
import { isRevealed } from "./launch-model";
import { useLaunch } from "./launch-store";

/**
 * The status bar under every screen: dark icons on a light theme, light on a dark one. "default",
 * which React Native also asks for with nothing mounted, won't do: Android draws it white whatever
 * the background, and iOS goes by the phone's own light or dark, not by the theme picked in
 * Appearance or the night theme. The bar mounted last wins, so the root layout mounts this one
 * first and it never unmounts: coming back, it would cover a screen's own.
 */
export function AppStatusBar() {
	const theme = useScheme();
	const phone = useColorScheme();
	const followsPhone = useAppStore(
		(s) => s.theme === "system" && s.colorThemeId === "default"
	);
	const cover = useLaunch((s) => (isRevealed(s.phase) ? null : s.scheme));
	const shown = cover ?? theme;
	// Left to iOS where the two agree: before iOS 26 it also turns its own icons white over the
	// black above a sheet, and never the ones asked for by name. Only an app that follows the
	// phone is told what the phone is set to.
	const leftToPhone = Platform.OS === "ios" && followsPhone && phone === shown;
	const named = shown === "dark" ? "light-content" : "dark-content";
	return <StatusBar barStyle={leftToPhone ? "default" : named} />;
}
