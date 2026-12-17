import { NO_GESTURE, type RootScreen } from "@/lib/root-screen";

export const careScreens: readonly RootScreen[] = [
	{ capture: "allowed", name: "crisis-resources", options: NO_GESTURE },
	{ capture: "follows", name: "trusted-bridge" },
];
