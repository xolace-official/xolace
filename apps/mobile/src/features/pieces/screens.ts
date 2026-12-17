import { fitSheet, type RootScreen } from "@/lib/root-screen";

/** The Sections sheet stands almost full height: its parts scroll under ✕ and ✓. */
const SECTIONS_DETENT = 0.92;

export const piecesScreens: readonly RootScreen[] = [
	{
		capture: "follows",
		name: "pieces/compose",
		options: { headerShown: true },
	},
	{
		capture: "follows",
		name: "pieces/sections",
		options: (context) => ({
			...fitSheet(context),
			headerShown: false,
			sheetAllowedDetents: [SECTIONS_DETENT],
		}),
	},
];
