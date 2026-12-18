import { fitSheet, PLAYER_OPTIONS, type RootScreen } from "@/lib/root-screen";

const TRANSCRIPT_DETENT = 0.7;

export const lanternScreens: readonly RootScreen[] = [
	{
		capture: "follows",
		name: "lantern-welcome",
		options: { ...PLAYER_OPTIONS, gestureEnabled: false },
	},
	{
		capture: "allowed",
		name: "library/[slug]",
		options: ({ reducedMotion }) => ({
			animation: reducedMotion ? "fade" : "default",
		}),
	},
	{
		capture: "follows",
		name: "reader-appearance",
		options: (context) => ({
			...fitSheet(context),
			sheetLargestUndimmedDetentIndex: "last",
		}),
	},
	{ capture: "follows", name: "reader-sources", options: fitSheet },
	{
		capture: "follows",
		name: "reader-transcript",
		options: (context) => ({
			...fitSheet(context),
			sheetAllowedDetents: [TRANSCRIPT_DETENT],
		}),
	},
];
