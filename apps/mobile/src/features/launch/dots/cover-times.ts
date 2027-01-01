import { type LaunchLanding, LAUNCH_TIMING as T } from "../launch-model";

/** The dots flying to the sky's sun and the app opening from it, in seconds since leaving. */
export const TO_SKY = {
	/** One dot's own flight, and how long the farthest and the latest wait first. */
	fly: 0.38,
	late: { far: 0.1, own: 0.08 },
	/** The cover's own sun gives way as the app opens: the real one sits behind a hill and a card. */
	off: { from: 0.56, take: 0.3 },
	open: { from: 0.52, take: 0.42 },
	over: 0.94,
	sun: { from: 0.3, take: 0.33 },
} as const;

/**
 * The first run's own dots take over where the cover's are, and its dark ground spreads
 * from the middle. It starts a moment in, once the cover's own ground is surely drawn.
 */
export const TO_FIRST_RUN = {
	over: 0.72,
	spread: { from: 0.1, take: 0.62 },
	swap: { from: 0.1, take: 0.25 },
} as const;

/** Once this long has passed the cover draws its ground itself, so its view can go. */
export const OWN_GROUND_S = 0.08;

/** Seconds from leaving until the cover has nothing left to draw. */
export function coverOver(ending: LaunchLanding | null, reduced: boolean) {
	if (ending) {
		return ending.kind === "sky" ? TO_SKY.over : TO_FIRST_RUN.over;
	}
	return (reduced ? T.reducedExitMs : T.exitMs) / 1000;
}
