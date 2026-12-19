// PROTOTYPE (#1191). Throwaway.
import type { RootScreen } from "@/lib/root-screen";

export const kitsPrototypeScreens: readonly RootScreen[] = [
	{ capture: "allowed", name: "kits-prototype" },
	{
		capture: "allowed",
		name: "kits-prototype-make",
		options: { presentation: "modal" },
	},
	{
		capture: "allowed",
		name: "kits-prototype-saved",
		options: { presentation: "modal" },
	},
];
