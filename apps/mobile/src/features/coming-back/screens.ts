import { DETACHED_SHEET, fitSheet, type RootScreen } from "@/lib/root-screen";

export const comingBackScreens: readonly RootScreen[] = [
	{ capture: "follows", name: "welcome-back", options: DETACHED_SHEET },
	{
		capture: "blocked",
		name: "check-in",
		options: ({ background }) => ({
			contentStyle: { backgroundColor: background },
			headerShown: false,
			presentation: "modal",
		}),
	},
	// Their own tool, from the check-in's next step (#1108).
	{ capture: "follows", name: "check-in-tool", options: fitSheet },
];
