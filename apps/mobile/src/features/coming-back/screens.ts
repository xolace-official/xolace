import { DETACHED_SHEET, fitSheet, type RootScreen } from "@/lib/root-screen";

export const comingBackScreens: readonly RootScreen[] = [
	{ name: "welcome-back", options: DETACHED_SHEET },
	{
		name: "check-in",
		options: ({ background }) => ({
			contentStyle: { backgroundColor: background },
			headerShown: false,
			presentation: "modal",
		}),
	},
	// Their own tool, from the check-in's next step (#1108).
	{ name: "check-in-tool", options: fitSheet },
];
