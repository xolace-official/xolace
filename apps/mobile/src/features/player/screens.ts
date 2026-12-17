import type { RootScreen } from "@/lib/root-screen";

export const playerScreens: readonly RootScreen[] = [
	{
		capture: "follows",
		name: "player",
		options: ({ reducedMotion }) => ({
			animation: reducedMotion ? "fade" : "slide_from_bottom",
			presentation: "transparentModal",
		}),
	},
	// #1006: a ready piece in the full-screen player, pushed: zoomed from its
	// card's cover on iOS 18+, an ordinary push with Reduce Motion or earlier.
	{ capture: "follows", name: "pieces/[id]", options: { headerShown: false } },
];
