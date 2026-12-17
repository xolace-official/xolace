import { fitSheet, NO_GESTURE, type RootScreen } from "@/lib/root-screen";

export const peerReflectionScreens: readonly RootScreen[] = [
	{ capture: "follows", name: "peer-reflections", options: NO_GESTURE },
	{ capture: "follows", name: "report-reflection", options: fitSheet },
];
