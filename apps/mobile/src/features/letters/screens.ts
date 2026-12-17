import { fitSheet, type RootScreen } from "@/lib/root-screen";

const PUSHED = { headerShown: true } as const;

export const lettersScreens: readonly RootScreen[] = [
	{ capture: "follows", name: "letters/index", options: PUSHED },
	{ capture: "blocked", name: "letters/write", options: PUSHED },
	{ capture: "blocked", name: "letters/read/[id]", options: PUSHED },
	{ capture: "follows", name: "letters/report", options: fitSheet },
];
