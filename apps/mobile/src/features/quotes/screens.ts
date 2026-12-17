import type { RootScreen } from "@/lib/root-screen";

export const quotesScreens: readonly RootScreen[] = [
	{ capture: "allowed", name: "quotes/index" },
	{ capture: "allowed", name: "quotes/archive" },
];
