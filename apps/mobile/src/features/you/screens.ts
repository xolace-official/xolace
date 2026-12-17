import { DETACHED_SHEET, fitSheet, type RootScreen } from "@/lib/root-screen";

export const youScreens: readonly RootScreen[] = [
	{ capture: "follows", name: "avatar", options: DETACHED_SHEET },
	{ capture: "follows", name: "steadiness-face-info", options: fitSheet },
	{ capture: "blocked", name: "moments/index" },
	{ capture: "blocked", name: "moments/session/[id]" },
];
