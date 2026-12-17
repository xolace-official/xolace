import type { VoiceSlug } from "@xolace/backend/convex/lib/voices";
import type { CrossPlatformSymbol } from "@/lib/cross-platform-symbol";

export type VoiceValue = VoiceSlug | "auto";

export interface VoiceOption {
	description: string;
	label: string;
	premium?: boolean;
	symbol: CrossPlatformSymbol;
	value: VoiceValue;
}

export const VOICE_OPTIONS: VoiceOption[] = [
	{
		description: "Matches your mirror tone",
		label: "Auto",
		symbol: {
			android: "auto_awesome",
			ios: "wand.and.stars",
			web: "auto_awesome",
		},
		value: "auto",
	},
	{
		description:
			"Older and unhurried. Like someone who's heard a lot and isn't in a rush.",
		label: "Sage",
		premium: true,
		symbol: { android: "eco", ios: "leaf.fill", web: "eco" },
		value: "sage",
	},
	{
		description: "Soft-spoken, with a gentle lilt. Easy to sit with.",
		label: "Wren",
		premium: true,
		symbol: { android: "flutter_dash", ios: "bird.fill", web: "flutter_dash" },
		value: "wren",
	},
	{
		description: "Calm and steady. Holds the ground when your thoughts won't.",
		label: "Vesper",
		premium: true,
		symbol: {
			android: "nights_stay",
			ios: "moon.stars.fill",
			web: "nights_stay",
		},
		value: "vesper",
	},
	{
		description:
			"Low and gravelly. Close, like someone leaning in across the fire.",
		label: "Ash",
		premium: true,
		symbol: {
			android: "local_fire_department",
			ios: "flame.fill",
			web: "local_fire_department",
		},
		value: "ash",
	},
];

export const TALK_CAST = VOICE_OPTIONS.filter(
	(o): o is VoiceOption & { value: VoiceSlug } => o.value !== "auto"
);
