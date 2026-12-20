import type { RootScreen } from "@/lib/root-screen";

export const kitsScreens: readonly RootScreen[] = [
	{
		capture: "follows",
		name: "kits/[kitId]",
		options: {
			headerBackButtonDisplayMode: "minimal",
			headerShadowVisible: false,
			headerShown: true,
			title: "",
		},
	},
];
