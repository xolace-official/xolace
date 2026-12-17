// Talk's look carousel: each look is a companion body, drawn in the body's own colour.
// Look ids are saved per user (talkLookValidator), so every id stays valid: `theme` and
// `chalk` left the carousel and a saved one draws as `xolace`.
import type { TalkLook } from "@xolace/backend/convex/lib/voices";
import type { EyeStyle } from "@/components/xolace-face/face-geo";
import type { BodyName } from "@/components/xolace-face/volume/companions";

interface Look {
	body: BodyName;
	eyes: EyeStyle;
	glow: `talk-glow-${string}`;
	label: string;
}

const FLUX: Look = {
	body: "flame",
	eyes: "round",
	glow: "talk-glow-flux",
	label: "Flux",
};

export const LOOKS: Record<TalkLook, Look> = {
	chalk: FLUX,
	dusk: {
		body: "cloud",
		eyes: "sparkle",
		glow: "talk-glow-dusk",
		label: "Dusk",
	},
	ember: {
		body: "lantern",
		eyes: "sparkle",
		glow: "talk-glow-marigold",
		label: "Marigold",
	},
	moss: {
		body: "sprout",
		eyes: "sleepy",
		glow: "talk-glow-moss",
		label: "Moss",
	},
	theme: FLUX,
	tide: {
		body: "teacup",
		eyes: "round",
		glow: "talk-glow-tide",
		label: "Tide",
	},
	xolace: FLUX,
};

/** The carousel, in order. A saved look not in it (theme, chalk) selects the first. */
export const LOOK_ORDER: readonly TalkLook[] = [
	"xolace",
	"tide",
	"moss",
	"dusk",
	"ember",
];

export const lookIndex = (look: TalkLook): number =>
	Math.max(0, LOOK_ORDER.indexOf(look));

export const lookAt = (index: number): TalkLook =>
	LOOK_ORDER[index] ?? "xolace";

export const faceProps = (look: TalkLook) => {
	const { body, eyes } = LOOKS[look];
	return { body, eyes };
};
