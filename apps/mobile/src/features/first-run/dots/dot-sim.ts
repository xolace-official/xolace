import {
	BLUE,
	GREEN,
	LOOSE,
	RADIUS as LOOSE_R,
	placeLoose,
	RED,
} from "@/lib/loose-dots/loose-dots";
import { clamp, easeIO, lerp, TAU } from "../first-run-motion";
import {
	ageB,
	ageSeat,
	ageT,
	BEAT,
	LANDING,
	NAMED_AT,
	OPEN,
	type SEng,
	seatedIn,
} from "../story/story-scene";
import {
	aimLight,
	EMBERS,
	freshLight,
	type Light,
	OUT,
	stepEmbers,
	stepLight,
} from "./dot-light";
import { AT, DOTS, PART, SHAPE, type Shape, STRIDE } from "./formations";

/** The place beside Flux, where the coal lands. */
export const SEAT_PT = { x: 288, y: 322 } as const;
export const SPRITES = DOTS + EMBERS;

/** A dot waiting behind another, as a share of its size: the two part as they set off. */
const BEHIND = 0.55;

/** By shape: ms for the slowest dot to arrive. */
const SWEEP = [1100, 1350, 1300, 1300, 1300, 1300, 1300, 1250] as const;
/** The share of a sweep one dot's own move takes; the rest is waiting its turn. */
const TRAVEL = 0.54;
const FADE_RM = 250;

const SPRING = { damp: 7.5, pull: 52 } as const;
const FINGER = { push: 4600, reach: 70 } as const;
const HOP = { h: 7, share: 0.55 } as const;
/** The colour at the front of the light as it spreads through your place. */
const CATCHING = [255, 214, 140] as const;

/** Numbers per dot between frames: now, where it set off from, its own quirks, and its push. */
const X = 0;
const Y = 1;
const RADIUS = 2;
const R = 3;
const G = 4;
const B = 5;
const ALPHA = 6;
const FROM = 7;
const DELAY = 14;
const LATE = 15;
const PHASE = 16;
const COS = 17;
const SIN = 18;
const BOW = 19;
const OX = 20;
const OY = 21;
const VX = 22;
const VY = 23;
const W = 24;

/** The launch cover's dots, which the first run's own set off from. */
export interface LooseStart {
	dots: Float32Array;
	/** Seconds they have been drifting. */
	drift: number;
	/** Their cloud's middle on the board, and how many board points a screen point is. */
	scale: number;
	x: number;
	y: number;
}

/** Where everything is now. It lives on the UI thread and is changed in place. */
export interface DotSim {
	d: Float32Array;
	last: number;
	light: Light;
	/** Until the first picture is made: a dot still waiting its turn goes on drifting. */
	loose: { start: LooseStart; which: number[] } | null;
	out: Float32Array;
	shape: number;
	since: number;
}

/** Puts each dot's setting-off point where the cover's own dot is after `drift` seconds. */
function driftLoose(d: Float32Array, loose: DotSim["loose"], drift: number) {
	"worklet";
	if (!loose) {
		return;
	}
	const { start, which } = loose;
	const at = new Float32Array((start.dots.length / LOOSE) * 2);
	placeLoose(start.dots, drift, start.scale, at);
	for (let i = 0; i < DOTS; i++) {
		d[i * W + FROM + X] = start.x + at[which[i] * 2];
		d[i * W + FROM + Y] = start.y + at[which[i] * 2 + 1];
	}
}

/**
 * For each dot, the cover's dot it starts behind. Both go left to right, so the cloud
 * closes into a picture without the dots crossing over.
 */
function pairLoose({ dots, drift }: LooseStart): number[] {
	"worklet";
	const count = dots.length / LOOSE;
	const at = new Float32Array(count * 2);
	placeLoose(dots, drift, 1, at);
	const order = Array.from({ length: count }, (_, i) => i).sort(
		(a, b) => at[a * 2] - at[b * 2]
	);
	return Array.from(
		{ length: DOTS },
		(_, i) => order[Math.floor((i / DOTS) * count)]
	);
}

/** The same dots every run: nothing here needs to be surprising, only uneven. */
export function freshDots(start: LooseStart): DotSim {
	"worklet";
	let seed = 7;
	const random = () => {
		seed = (seed * 16_807) % 2_147_483_647;
		return seed / 2_147_483_647;
	};
	const d = new Float32Array(DOTS * W);
	const which = pairLoose(start);
	for (let i = 0; i < DOTS; i++) {
		const k = i * W;
		const phase = random() * TAU;
		d[k + PHASE] = phase;
		d[k + COS] = Math.cos(phase);
		d[k + SIN] = Math.sin(phase);
		d[k + DELAY] = 0.34 * (i / DOTS) + 0.12 * random();
		d[k + LATE] = random();
		d[k + BOW] = random() < 0.5 ? -30 : 30;
		const from = which[i] * LOOSE;
		const front = i === 0 || which[i] !== which[i - 1];
		d[k + RADIUS] =
			start.dots[from + LOOSE_R] * start.scale * (front ? 1 : BEHIND);
		d[k + R] = start.dots[from + RED];
		d[k + G] = start.dots[from + GREEN];
		d[k + B] = start.dots[from + BLUE];
		d[k + ALPHA] = 1;
	}
	return {
		d,
		last: 0,
		light: freshLight(random),
		loose: { start, which },
		out: new Float32Array(SPRITES * OUT),
		shape: -1,
		since: 0,
	};
}

/** The picture the dots should be making. */
function shapeOf(e: SEng): Shape {
	"worklet";
	if (ageSeat(e) >= 0) {
		return SHAPE.beside;
	}
	if (e.beat === LANDING) {
		return e.rm || ageT(e) >= OPEN.flux ? SHAPE.flux : SHAPE.wordmark;
	}
	if (e.beat === BEAT.mirror) {
		return e.rm || ageB(e) >= NAMED_AT ? SHAPE.wornOut : SHAPE.tangle;
	}
	if (e.beat === BEAT.vent) {
		return SHAPE.vent;
	}
	return e.beat === BEAT.crowd ? SHAPE.crowd : SHAPE.pair;
}

/** Turn towards a new picture from wherever each dot is, mid-move included. */
function aim(sim: DotSim, shape: Shape, now: number) {
	"worklet";
	const { d } = sim;
	for (let k = 0; k < d.length; k += W) {
		for (let c = 0; c < FROM; c++) {
			d[k + FROM + c] = d[k + c];
		}
	}
	if (sim.shape >= 0) {
		sim.loose = null;
	}
	aimLight(sim.light, shape);
	sim.shape = shape;
	sim.since = now;
}

/**
 * One frame. `forms` holds a formation per shape; until the next one has loaded the dots
 * hold the picture they have.
 */
export function stepDots(
	sim: DotSim,
	e: SEng,
	forms: readonly (Float32Array | null)[]
) {
	"worklet";
	const wanted = shapeOf(e);
	if (sim.shape !== wanted && forms[wanted]) {
		aim(sim, wanted, e.now);
	}
	const form = forms[sim.shape];
	if (!form) {
		return;
	}
	const { d, out, shape } = sim;
	const dt = clamp((e.now - sim.last) / 1000, 0, 0.033);
	sim.last = e.now;
	const still = e.rm;
	const sweep =
		still || e.hold >= 0 ? 1 : clamp((e.now - sim.since) / SWEEP[shape]);
	const moving = sweep < 1;
	if (moving && sim.loose) {
		const { drift } = sim.loose.start;
		driftLoose(d, sim.loose, drift + (e.now - sim.since) / 1000);
	}
	const t = ageT(e) / 1000;
	stepLight(sim.light, shape, sweep, dt);
	const embersShown = still ? 0 : sim.light.lit * (1 - e.vent);
	stepEmbers(sim.light, out, DOTS, t, embersShown);

	const fade = still ? clamp((e.now - sim.since) / FADE_RM) : 1;
	const card = ageB(e) / 1000;
	const on = seatedIn(e);
	const hop = still ? 0 : Math.sin(clamp(on / HOP.share) * Math.PI) * HOP.h;
	const unlit = 0.34 + (still ? 0 : 0.08 * Math.sin(t * 2.2));
	const finger = e.down && !still && shape !== SHAPE.vent;
	const swell = 1 + Math.sin(t * 1.5);
	const swellYou = 1 + Math.sin(t * 1.5 + 1.2);
	const flicker = t * 9;
	const ripple = t * 2;

	for (let i = 0; i < DOTS; i++) {
		const k = i * W;
		const f = i * STRIDE;
		const o = i * OUT;
		const part = form[f + AT.part];
		const z = form[f + AT.z];
		const phase = d[k + PHASE];
		const homeX = form[f + AT.x];
		const homeY = form[f + AT.y];
		let x = homeX;
		let y = homeY;
		let radius = form[f + AT.radius];
		let r = form[f + AT.r];
		let g = form[f + AT.g];
		let b = form[f + AT.b];
		let alpha = 1;

		if (!still) {
			if (shape === SHAPE.flux || shape === SHAPE.vent) {
				y -= (460 - y) * 0.006 * swell;
			} else if (shape === SHAPE.beside) {
				y -=
					Math.max(0, 420 - y) * 0.007 * (part === PART.you ? swellYou : swell);
			} else if (shape === SHAPE.pair) {
				y += Math.sin(t * 1.6 + (part === PART.right ? 1.4 : 0)) * 1.8;
			} else if (shape === SHAPE.tangle) {
				x += Math.sin(z * 0.9 + t * 1.1) * 9;
				y += Math.cos(z * 1.3 + t * 0.9) * 9;
			}
		}

		let catching = false;
		if (part === PART.you) {
			const lit =
				on >= 1
					? 1
					: clamp(
							on * 2.3 - Math.hypot(homeX - SEAT_PT.x, homeY - SEAT_PT.y) / 190
						);
			alpha = lerp(unlit, 1, lit);
			radius *= lerp(0.58, 1, lit);
			catching = lit > 0 && lit < 1;
			y -= hop;
		} else if (shape === SHAPE.crowd && !still) {
			alpha = 0.2 + 0.8 * clamp((card - 0.7 - z) / 0.5);
		}

		let q = 1;
		if (moving) {
			q = easeIO((sweep - d[k + DELAY]) / TRAVEL);
			const bow = q > 0 && q < 1 ? Math.sin(Math.PI * q) * d[k + BOW] : 0;
			const a = k + FROM;
			x = lerp(d[a + X], x, q) + d[k + COS] * bow;
			y = lerp(d[a + Y], y, q) + d[k + SIN] * bow;
			radius = lerp(d[a + RADIUS], radius, q);
			r = lerp(d[a + R], r, q);
			g = lerp(d[a + G], g, q);
			b = lerp(d[a + B], b, q);
			alpha = lerp(d[a + ALPHA], alpha, q);
		}
		d[k + X] = x;
		d[k + Y] = y;
		d[k + RADIUS] = radius;
		d[k + R] = r;
		d[k + G] = g;
		d[k + B] = b;
		d[k + ALPHA] = alpha;
		alpha *= fade;

		if (!still && q > 0.9) {
			radius *=
				part === PART.fire
					? 1 + 0.28 * Math.sin(flicker + phase)
					: 1 +
						0.07 *
							Math.sin(ripple - (Math.abs(x - 195) + Math.abs(y - 330)) * 0.03);
		}
		if (catching) {
			[r, g, b] = CATCHING;
			radius *= 1.35;
		}

		const pushed =
			d[k + VX] !== 0 || d[k + VY] !== 0 || d[k + OX] !== 0 || d[k + OY] !== 0;
		if (finger || pushed) {
			let vx = d[k + VX];
			let vy = d[k + VY];
			let ox = d[k + OX];
			let oy = d[k + OY];
			const dx = x + ox - e.lx;
			const dy = y + oy - e.ly;
			const away = Math.hypot(dx, dy);
			if (finger && away > 0 && away < FINGER.reach) {
				const near = 1 - away / FINGER.reach;
				const push = (near * near * FINGER.push * dt) / away;
				vx += dx * push;
				vy += dy * push;
			}
			vx -= (SPRING.pull * ox + SPRING.damp * vx) * dt;
			vy -= (SPRING.pull * oy + SPRING.damp * vy) * dt;
			ox += vx * dt;
			oy += vy * dt;
			const rest =
				Math.abs(vx) + Math.abs(vy) < 0.5 && Math.abs(ox) + Math.abs(oy) < 0.05;
			d[k + VX] = rest ? 0 : vx;
			d[k + VY] = rest ? 0 : vy;
			d[k + OX] = rest ? 0 : ox;
			d[k + OY] = rest ? 0 : oy;
			x += ox;
			y += oy;
		}

		if (e.vent > 0) {
			if (still) {
				alpha *= 1 - e.vent;
			} else {
				const late = d[k + LATE];
				const u = clamp((e.vent * 1.5 - late * 0.5 - (y - 108) / 800) * 1.1);
				const gone = u * u;
				x += Math.sin(phase + t * 2 + gone * 4) * 46 * gone;
				y -= gone * (120 + 260 * late);
				alpha *= 1 - clamp(gone * 1.25);
				r = lerp(r, 255, u);
				g = lerp(g, 150, u);
				b = lerp(b, 70, u);
			}
		}

		out[o] = x;
		out[o + 1] = y;
		out[o + 2] = radius;
		out[o + 3] = r;
		out[o + 4] = g;
		out[o + 5] = b;
		out[o + 6] = alpha;
	}
}
