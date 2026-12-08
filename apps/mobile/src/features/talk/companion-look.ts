import type { TalkLook } from "@xolace/backend/convex/lib/voices";
import type { EyeStyle } from "@/components/xolace-face/face-geo";
import type { PaletteName } from "@/components/xolace-face/face-palette";
import type { BodyName } from "@/components/xolace-face/volume/companions";
import { TALK_LOOKS } from "@/lib/talk/talk-looks";

type Look = {
	label: string;
	body: BodyName;
	eyes: EyeStyle;
	palette: PaletteName;
	glow: `talk-glow-${string}` | "accent" | "foreground";
};

export const LOOKS: Record<TalkLook, Look> = {
	chalk: {
		body: "flame",
		eyes: "round",
		glow: "foreground",
		label: "Chalk",
		palette: "theme",
	},
	dusk: {
		body: "cloud",
		eyes: "sparkle",
		glow: "talk-glow-dusk",
		label: "Dusk",
		palette: "dusk",
	},
	ember: {
		body: "lantern",
		eyes: "sparkle",
		glow: "talk-glow-marigold",
		label: "Marigold",
		palette: "ember",
	},
	moss: {
		body: "sprout",
		eyes: "sleepy",
		glow: "talk-glow-moss",
		label: "Moss",
		palette: "moss",
	},
	theme: {
		body: "flame",
		eyes: "round",
		glow: "accent",
		label: "Theme",
		palette: "theme",
	},
	tide: {
		body: "teacup",
		eyes: "round",
		glow: "talk-glow-tide",
		label: "Tide",
		palette: "sea",
	},
	xolace: {
		body: "flame",
		eyes: "round",
		glow: "talk-glow-flux",
		label: "Flux",
		palette: "brand",
	},
};

export const LOOK_ORDER = TALK_LOOKS;

export const lookIndex = (look: TalkLook): number =>
	Math.max(0, LOOK_ORDER.indexOf(look));

export const lookAt = (index: number): TalkLook =>
	LOOK_ORDER[index] ?? "xolace";

export const faceProps = (look: TalkLook) => {
	const { body, eyes, palette } = LOOKS[look];
	return { body, eyes, palette };
};
