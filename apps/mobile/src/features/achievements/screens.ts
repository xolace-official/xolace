import { DETACHED_SHEET, type RootScreen } from "@/lib/root-screen";

export const achievementsScreens: readonly RootScreen[] = [
	{ capture: "follows", name: "achievements/index" },
	{ capture: "follows", name: "achievements/[achievementId]" },
	{ capture: "allowed", name: "badge-share", options: DETACHED_SHEET },
];
