import { Platform } from "react-native";
import { fitSheet, type RootScreen } from "@/lib/root-screen";

const REDUCED_FADE_MS = 200;

/**
 * The stars' light status bar, on iOS. On Android `RateScreen` mounts a bar instead:
 * once any screen there has set `statusBarStyle`, react-native-screens turns the icons white
 * on every later screen that doesn't.
 */
export const RATE_BAR =
	Platform.OS === "ios" ? ({ statusBarStyle: "light" } as const) : {};

export const ratingsScreens: readonly RootScreen[] = [
	{
		capture: "follows",
		name: "ratings/whats-new",
		options: ({ background }) => ({
			contentStyle: { backgroundColor: background },
			headerShown: false,
			presentation: "fullScreenModal",
		}),
	},
	{
		capture: "follows",
		name: "ratings/rate",
		options: ({ reducedMotion }) => ({
			animation: "fade",
			animationDuration: reducedMotion ? REDUCED_FADE_MS : undefined,
			headerShown: false,
			presentation: "fullScreenModal",
			...RATE_BAR,
		}),
	},
	{ capture: "follows", name: "ratings/tell-us", options: fitSheet },
];
