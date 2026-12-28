import { StatusBar } from "expo-status-bar";
import { Platform } from "react-native";
import { useScheme } from "@/design/scheme";
import { useLaunch } from "./launch-store";

/**
 * Android's status bar under every screen: dark icons on a light theme, light on a dark one.
 * With nothing mounted, React Native asks for "default", which Android draws as white icons
 * whatever the background. The root layout mounts it first, so a screen's own `StatusBar`,
 * mounted later, still wins. iOS picks the icons itself, so this draws nothing there.
 */
export function AppStatusBar() {
	const theme = useScheme();
	const cover = useLaunch((s) => (s.phase === "cover" ? s.scheme : null));
	if (Platform.OS !== "android") {
		return null;
	}
	return <StatusBar style={(cover ?? theme) === "dark" ? "light" : "dark"} />;
}
