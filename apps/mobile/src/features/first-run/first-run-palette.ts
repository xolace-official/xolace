export type RGB = readonly [number, number, number];

export function css(c: RGB, a = 1) {
	"worklet";
	// Rounded: a tiny alpha prints as `1.2e-9`, which Reanimated rejects by throwing.
	return `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${Math.round(Math.max(0, Math.min(1, a)) * 1000) / 1000})`;
}

const INK: RGB = [243, 240, 250];
const DARK: RGB = [25, 21, 36];
const EMBER: RGB = [245, 176, 79];

/** The one main button: light on the landing, then an ember outline that fills on the last card. */
export const CALL_COLORS = { dark: DARK, ember: EMBER, light: INK } as const;

/** Sign in with Apple's light button (HIG: a solid light fill on a dark ground). */
export const APPLE_COLORS = { fill: INK, ink: DARK } as const;

export const GLOW_COLORS = {
	seat: [245, 170, 90] as RGB,
	yours: [200, 160, 255] as RGB,
} as const;

export const COAL_COLORS = {
	core: [255, 246, 223] as RGB,
	halo: [245, 140, 50] as RGB,
	hot: [255, 207, 125] as RGB,
	spark: [255, 196, 110] as RGB,
} as const;

export function ink(a = 1) {
	"worklet";
	return css(INK, a);
}
