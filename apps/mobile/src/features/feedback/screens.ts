import { fitSheet, type RootScreen } from "@/lib/root-screen";

export const feedbackScreens: readonly RootScreen[] = [
	{ capture: "follows", name: "feedback", options: fitSheet },
];
