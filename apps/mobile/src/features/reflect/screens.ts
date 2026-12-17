import type { RootScreen } from "@/lib/root-screen";

export const reflectScreens: readonly RootScreen[] = [
	{
		capture: "blocked",
		name: "reflect",
		options: ({ reducedMotion }) => ({
			animation: reducedMotion ? "fade" : "default",
		}),
	},
];
