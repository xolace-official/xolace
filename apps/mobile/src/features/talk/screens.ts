import { fitSheet, type RootScreen } from "@/lib/root-screen";

export const talkScreens: readonly RootScreen[] = [
	// Listed for its capture choice; its options are the stack's defaults.
	{ capture: "blocked", name: "talk" },
	{ capture: "follows", name: "talk-style", options: fitSheet },
	{ capture: "follows", name: "talk-kept", options: fitSheet },
	{ capture: "follows", name: "more-talk-time", options: fitSheet },
];
