// PROTOTYPE (#987, #986). Throwaway.
import type { RootScreen } from "@/lib/root-screen";

export const piecesPrototypeScreens: readonly RootScreen[] = [
	{ name: "pieces-prototype" },
	// #986: the composer is a full-screen push (not a modal), from the Make tab and Kindling.
	{ name: "pieces-prototype-compose" },
	{
		name: "pieces-prototype-player",
		options: {
			animation: "slide_from_bottom",
			headerShown: false,
			presentation: "transparentModal",
		},
	},
];
