import { fitSheet, NO_GESTURE, type RootScreen } from "@/lib/root-screen";

export const sessionEndScreens: readonly RootScreen[] = [
	{ capture: "blocked", name: "session-end", options: NO_GESTURE },
	{ capture: "blocked", name: "session-follow-up", options: fitSheet },
];
