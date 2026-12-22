import { fitSheet, type RootScreen } from "@/lib/root-screen";

export const kitsScreens: readonly RootScreen[] = [
	{
		capture: "follows",
		name: "kits/index",
		options: {
			headerBackButtonDisplayMode: "minimal",
			headerShadowVisible: false,
			headerShown: true,
			title: "Your kits",
		},
	},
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
	// Their own tools' words fill it, and it nests its own stack.
	{ capture: "blocked", name: "kits/make" },
	{
		capture: "follows",
		name: "kits/timer",
		options: ({ background }) => ({
			contentStyle: { backgroundColor: background },
			gestureEnabled: false,
			headerShown: false,
			presentation: "fullScreenModal",
		}),
	},
	{ capture: "follows", name: "kits/reach-out", options: fitSheet },
];
