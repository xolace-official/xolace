import type { LaunchScheme } from "../launch-model";

/** `--color-launch-light` and `--color-launch-dark`, for the canvas. */
export const GROUND: Record<LaunchScheme, readonly [number, number, number]> = {
	dark: [14, 12, 21],
	light: [247, 245, 251],
};

/** A halo's rim: its own colour runs out into clear light, as Today's sky draws it. */
export const CLEAR = "rgba(255,255,255,0)";
