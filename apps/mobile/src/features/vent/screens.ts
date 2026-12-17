import type { RootScreen } from "@/lib/root-screen";

export const ventScreens: readonly RootScreen[] = [
	{
		capture: "blocked",
		name: "voice-vent",
		options: { animation: "fade", gestureEnabled: false },
	},
];
