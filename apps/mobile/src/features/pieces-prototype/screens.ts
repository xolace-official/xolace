// PROTOTYPE (#987). Throwaway.
import type { RootScreen } from "@/lib/root-screen";

export const piecesPrototypeScreens: readonly RootScreen[] = [
	{ name: "pieces-prototype" },
	{
		name: "pieces-prototype-compose",
		options: { presentation: "modal" },
	},
];
