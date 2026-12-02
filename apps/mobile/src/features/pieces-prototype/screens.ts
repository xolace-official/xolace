// PROTOTYPE (#987, #986). Throwaway.
import { fitSheet, type RootScreen } from "@/lib/root-screen";

export const piecesPrototypeScreens: readonly RootScreen[] = [
	{ name: "pieces-prototype" },
	// #986: the composer is a full-screen push (not a modal), from the Make tab and Kindling.
	{ name: "pieces-prototype-compose" },
	// #986: a finished piece zooms from its cover into the full player (iOS 18+); a push.
	{ name: "pieces-prototype-player", options: { headerShown: false } },
	// #986: the section editor, a tall sheet over the thread composer.
	{
		name: "pieces-prototype-sections",
		options: (ctx) => ({
			...fitSheet(ctx),
			headerShown: false,
			sheetAllowedDetents: [0.92],
		}),
	},
];
