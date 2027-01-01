/**
 * The dots Xolace opens with: the native splash's still picture (`bun run launch-art`
 * draws it from here), the launch cover that sets them drifting, and the first run, whose
 * own dots set off from wherever these have got to. One description, so none of them blinks.
 */

const COUNT = 190;
/** The side of the square that holds them all at rest, in points: the still's own size. */
export const LOOSE_BOX = 330;
/**
 * Android 12+ shows only the middle 192 dp of a splash icon, so there the dots start
 * gathered in and loosen to full size as they begin to drift.
 */
export const GATHERED = { box: 190, ms: 1200 } as const;

/** Numbers per dot: where it starts, its size and colour, and how it drifts. */
export const LOOSE = 9;
const ANGLE = 0;
const REACH = 1;
export const RADIUS = 2;
export const RED = 3;
export const GREEN = 4;
export const BLUE = 5;
const SPEED = 6;
const PHASE = 7;
/** 0 to 1, its own: who sets off late. */
export const LATE = 8;

const TAU = Math.PI * 2;
const GOLDEN_ANGLE = 2.399_96;
const SEED = 11;
const SWAY = { amount: 0.035, rate: 1.5 } as const;

/** The wordmark's gradient, left to right. */
const COLORS = [
	[255, 204, 146],
	[255, 195, 156],
	[255, 187, 170],
	[245, 187, 188],
	[238, 184, 204],
	[240, 177, 212],
	[225, 185, 214],
	[217, 187, 226],
	[198, 194, 226],
	[169, 204, 238],
	[148, 216, 238],
	[136, 221, 238],
] as const;
/** On a light ground every colour leans this much towards a deep violet. */
const LIGHT_LEAN = { amount: 0.12, to: [90, 60, 140] } as const;

/** The same dots every time: the still picture was drawn from them. */
export function looseDots(scheme: "light" | "dark"): Float32Array {
	let seed = SEED;
	const random = () => {
		seed = (seed * 16_807) % 2_147_483_647;
		return seed / 2_147_483_647;
	};
	const lean = scheme === "light" ? LIGHT_LEAN.amount : 0;
	const dots = new Float32Array(COUNT * LOOSE);
	for (let i = 0; i < COUNT; i++) {
		const out = Math.sqrt((i + 0.6) / COUNT);
		const color = COLORS[Math.floor(random() * COLORS.length)] ?? COLORS[0];
		const [r, g, b] = color.map(
			(c, at) => c * (1 - lean) + (LIGHT_LEAN.to[at] ?? 0) * lean
		);
		dots.set(
			[
				i * GOLDEN_ANGLE + random() * 0.5,
				14 + out * 138 + (random() - 0.5) * 12,
				1.3 + random() ** 2.2 * 4,
				r ?? 0,
				g ?? 0,
				b ?? 0,
				0.16 + 0.2 * (1 - out),
				random() * TAU,
				random(),
			],
			i * LOOSE
		);
	}
	return dots;
}

/** How big the whole cloud is after drifting for `seconds`, from `from` at rest up to 1. */
export function looseScale(seconds: number, from: number) {
	"worklet";
	const t = Math.min(1, Math.max(0, (seconds * 1000) / GATHERED.ms));
	return from + (1 - from) * t * t * (3 - 2 * t);
}

/**
 * Where each dot is after drifting for `seconds`, from the middle of the screen, written
 * into `out` as x, y. At 0 they are exactly where the still picture has them, and they
 * ease off from there.
 */
export function placeLoose(
	dots: Float32Array,
	seconds: number,
	scale: number,
	out: Float32Array
) {
	"worklet";
	const g = (seconds * seconds) / (seconds + 0.5);
	for (let i = 0, k = 0; k < dots.length; i += 2, k += LOOSE) {
		const angle = (dots[k + ANGLE] ?? 0) + g * (dots[k + SPEED] ?? 0);
		const phase = dots[k + PHASE] ?? 0;
		const sway = Math.sin(g * SWAY.rate + phase) - Math.sin(phase);
		const reach = (dots[k + REACH] ?? 0) * (1 + SWAY.amount * sway) * scale;
		out[i] = Math.cos(angle) * reach;
		out[i + 1] = Math.sin(angle) * reach;
	}
}
