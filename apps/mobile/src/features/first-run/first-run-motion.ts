import type { RGB } from "./first-run-palette";

export const TAU = Math.PI * 2;

export function clamp(v: number, a = 0, b = 1) {
	"worklet";
	return Math.min(b, Math.max(a, v));
}
export function lerp(a: number, b: number, t: number) {
	"worklet";
	return a + (b - a) * t;
}
export function seg(t: number, a: number, b: number) {
	"worklet";
	return clamp((t - a) / (b - a));
}
export function ease(t: number) {
	"worklet";
	return 1 - (1 - clamp(t)) ** 3;
}
export function easeIO(t: number) {
	"worklet";
	const x = clamp(t);
	return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
}
export function fs(t: number, w: number, z: number) {
	"worklet";
	if (t <= 0) {
		return 0;
	}
	const wd = w * Math.sqrt(1 - z * z);
	return (
		1 -
		Math.exp(-z * w * t) *
			(Math.cos(wd * t) + ((z * w) / wd) * Math.sin(wd * t))
	);
}
export function mixRGB(a: RGB, b: RGB, t: number): RGB {
	"worklet";
	return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

const MAX_STEP_MS = 100;

export function nextNow(
	now: number,
	frame: { timestamp: number; timeSincePreviousFrame: number | null }
) {
	"worklet";
	if (now === 0) {
		return frame.timestamp;
	}
	return now + Math.min(MAX_STEP_MS, frame.timeSincePreviousFrame ?? 16);
}

export const BOARD = { h: 844, status: 54, w: 390 } as const;

/**
 * Where the phone-sized board sits. W, H, dx, dy and inset are in board points:
 * on a tablet the whole first run is drawn on a virtual screen of W x H and
 * scaled up by `s` to fill the real one. `inset` is how far the board's column
 * sits in from each side of that screen; full-width controls start there. On a
 * phone `s` is 1 and `inset` 0, so controls span the screen as they always did.
 */
export interface Stage {
	dx: number;
	dy: number;
	H: number;
	inset: number;
	s: number;
	W: number;
}
