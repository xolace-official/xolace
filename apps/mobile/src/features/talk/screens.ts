import { fitSheet, type RootScreen } from "@/lib/root-screen";

export const talkScreens: readonly RootScreen[] = [
	{ name: "talk-style", options: fitSheet },
	{ name: "talk-kept", options: fitSheet },
	{ name: "more-talk-time", options: fitSheet },
];
