import { fitSheet, NO_GESTURE, type RootScreen } from "@/lib/root-screen";

export const sitWithThisScreens: readonly RootScreen[] = [
	{ capture: "follows", name: "sit-with-this", options: NO_GESTURE },
	{ capture: "follows", name: "sit-with-this-swap", options: fitSheet },
];
