import { PLAYER_OPTIONS, type RootScreen } from "@/lib/root-screen";

export const exploreScreens: readonly RootScreen[] = [
	{
		capture: "follows",
		name: "browse-intro",
		options: { ...PLAYER_OPTIONS, gestureEnabled: false },
	},
];
