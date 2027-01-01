import { lerp } from "../first-run-motion";
import { SHAPE, type Shape } from "./formations";

export const EMBERS = 22;
/** Numbers per ember: side, speed, offset, phase, size. */
const EMBER_W = 5;

/** Numbers per sprite in an `out`: x, y, radius, r, g, b, alpha. */
export const OUT = 7;

/** By shape: the light behind it, as x, y, reach, r, g, b and strength. */
const GLOW = [
	[195, 448, 260, 245, 160, 70, 0],
	[195, 448, 280, 245, 160, 70, 0.3],
	[195, 330, 300, 70, 150, 180, 0.26],
	[195, 330, 300, 70, 150, 180, 0.26],
	[195, 330, 300, 235, 100, 50, 0.26],
	[195, 330, 300, 245, 180, 80, 0.26],
	[195, 330, 300, 80, 190, 140, 0.26],
	[104, 388, 250, 245, 160, 70, 0.34],
] as const;
/** By shape: where its embers rise from, as x, y and how wide. None where width is 0. */
const RISE = [
	[195, 440, 0],
	[195, 440, 1],
	[195, 440, 0],
	[195, 440, 0],
	[195, 262, 0.35],
	[195, 440, 0],
	[195, 440, 0],
	[104, 392, 0.8],
] as const;

/** The glow behind the dots and the embers over them. Changed in place, like the dots. */
export interface Light {
	embers: Float32Array;
	/** x, y, reach, r, g, b and strength, now and when the picture last changed. */
	glow: number[];
	glowFrom: number[];
	/** How much the embers show, 0 to 1, and where from. */
	lit: number;
	rise: readonly number[];
}

export function freshLight(random: () => number): Light {
	"worklet";
	const embers = new Float32Array(EMBERS * EMBER_W);
	for (let k = 0; k < embers.length; k += EMBER_W) {
		embers[k] = (random() - 0.5) * 44;
		embers[k + 1] = 0.22 + random() * 0.3;
		embers[k + 2] = random();
		embers[k + 3] = random() * Math.PI * 2;
		embers[k + 4] = 0.8 + random() * 1.5;
	}
	return {
		embers,
		glow: [...GLOW[SHAPE.wordmark]],
		glowFrom: [...GLOW[SHAPE.wordmark]],
		lit: 0,
		rise: RISE[SHAPE.flux],
	};
}

export function aimLight(light: Light, shape: Shape) {
	"worklet";
	light.glowFrom = [...light.glow];
	if (RISE[shape][2] > 0) {
		light.rise = RISE[shape];
	}
}

export function stepLight(
	light: Light,
	shape: number,
	sweep: number,
	dt: number
) {
	"worklet";
	const to = GLOW[shape];
	for (let c = 0; c < to.length; c++) {
		light.glow[c] = lerp(light.glowFrom[c], to[c], sweep);
	}
	const want = RISE[shape][2] > 0 && sweep > 0.4 ? 1 : 0;
	light.lit += (want - light.lit) * Math.min(1, dt * (want ? 2.5 : 7));
}

/** Written into `out` from sprite `first` on. */
export function stepEmbers(
	light: Light,
	out: Float32Array,
	first: number,
	t: number,
	shown: number
) {
	"worklet";
	const { embers } = light;
	const [x, y, wide] = light.rise;
	for (let i = 0; i < EMBERS; i++) {
		const k = i * EMBER_W;
		const o = (first + i) * OUT;
		const q = (t * embers[k + 1] + embers[k + 2]) % 1;
		out[o] =
			x +
			embers[k] * wide * (1 - q * 0.2) +
			Math.sin(q * 7 + embers[k + 3]) * 14 * q;
		out[o + 1] = y - q * 230;
		out[o + 2] = embers[k + 4] * (1 - q * 0.5);
		out[o + 3] = 255;
		out[o + 4] = 190 - 70 * q;
		out[o + 5] = 90;
		out[o + 6] = Math.sin(Math.PI * q) * 0.8 * shown;
	}
}
