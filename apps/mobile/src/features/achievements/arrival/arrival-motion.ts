import { CONFETTI, RING_SPARK } from "@/features/achievements/badge-palette";
import {
	clamp,
	easeIO,
	easeOut,
	fs,
	hash,
	lerp,
	seg,
	TAU,
} from "@/features/achievements/motion-math";

const BOARD = { h: 844, status: 54, w: 390 } as const;
export const HELD = { r: 118, y: 318 } as const;
export const COIN = HELD.r * 2;
const FIRE = { dx: -6, y: 362 } as const;
const COUNT_Y = 452;
export const LIFT = -48;
export const LAND = 520;
export const MS_DONE = 4200;
export const T = {
	cta: 3500,
	day0: 2500,
	dayStep: 110,
	freeze: 3150,
	label: 1150,
	lift: 1900,
	liftFor: 500,
	line: 1450,
	roll: 1000,
	rollFor: 360,
	today: 220,
	token: 3450,
	week: 2100,
} as const;
export const RV = {
	copy: 680,
	cta: 860,
	eye: 300,
	hint: 2400,
	sparks: 760,
	title: 600,
} as const;
export const X_MS = 440;
const CLOSE_MS = 260;
export const CLOSE_GO_MS = 300;
const OUT_MS = 360;
export const BADGE_AFTER_MS = 200;
const HOP_MS = 360;
const HOP = 16;
const MS_STOP = 8400;
const FALL_STOP = 7100;
const BURST_LAST = 26 * 12 + 3500;
const PUFF_MS = 1500;
const REDUCED_MS = 300;
const GLOW_MS = 2800;
export const SPARKLE_MS = 2400;
const SHIMMER_EVERY = 6000;
export const FX_LOOP_MS = 84_000;
export const FRICTION = 3.8;
export const SETTLE_SPEED = 2.2;
export const SNAP_MS = 300;
const DROP = { from: -150, w: 7.4, z: 0.74 } as const;
const GROW = { from: 0.6, w: 11.83, z: 0.465 } as const;
const TURN = { w: 5.2, z: 0.68 } as const;
const TILT = { amp: 0.25, ms: 600 } as const;
const SWAY = { amp: 0.08, from: 900, in: 500, period: 5500 } as const;
const CLOSE_SHRINK = 0.08;
const BAND_MS = 520;
const BLOOM_IN = 400;
const BREATH = { rest: 0.85, swing: 0.15 } as const;
const REVEAL_MS = 380;
const REDUCED_FADE_MS = 200;

export interface Geo {
	cx: number;
	cy: number;
	dy: number;
	fx: number;
	fy: number;
	H: number;
	hy: number;
	W: number;
}

export function geoFor(W: number, H: number, top: number): Geo {
	const dy = top - BOARD.status;
	return {
		cx: W / 2,
		cy: COUNT_Y + dy,
		dy,
		fx: W / 2 + FIRE.dx,
		fy: FIRE.y + dy,
		H,
		hy: HELD.y + dy,
		W,
	};
}

export interface Piece {
	ang: number;
	burst: boolean;
	col: string;
	delay: number;
	dur: number;
	flut: number;
	front: boolean;
	h: number;
	i: number;
	rad: number;
	round: boolean;
	spin: number;
	sway: number;
	w: number;
	x0: number;
}
const NB = 26;
const NR = 34;
const BURST_SPREAD = 0.4;
const BURST_REACH = { base: 110, more: 120 } as const;
const ROUND_ABOVE = { burst: 0.62, fall: 0.6 } as const;
const DOT = 8;
const RECT = { h: 11, hMore: 4, w: 6, wMore: 3 } as const;
const FRONT_BELOW = -0.25;

const shape = (round: boolean, i: number, kw: number, kh: number) => ({
	h: round ? DOT : RECT.h + RECT.hMore * hash(i, kh),
	round,
	w: round ? DOT : RECT.w + RECT.wMore * hash(i, kw),
});

export const PIECES: readonly Piece[] = [
	...Array.from({ length: NB }, (_, i): Piece => {
		const ang = (i / NB) * TAU + (hash(i, 1) - 0.5) * BURST_SPREAD;
		return {
			...shape(hash(i, 7) > ROUND_ABOVE.burst, i, 8, 9),
			ang,
			burst: true,
			col: CONFETTI[i % CONFETTI.length],
			delay: 0,
			dur: 0,
			flut: 4 + 4 * hash(i, 6),
			front: i % 2 === 0 && Math.sin(ang) < FRONT_BELOW,
			i,
			rad: BURST_REACH.base + BURST_REACH.more * hash(i, 2),
			spin: (hash(i, 4) > 0.5 ? 1 : -1) * (160 + 260 * hash(i, 5)),
			sway: 0,
			x0: 0,
		};
	}),
	...Array.from(
		{ length: NR },
		(_, i): Piece => ({
			...shape(hash(i, 17) > ROUND_ABOVE.fall, i, 18, 19),
			ang: 0,
			burst: false,
			col: CONFETTI[(i + 2) % CONFETTI.length],
			delay: hash(i, 13) * 1800,
			dur: 3000 + hash(i, 12) * 1400,
			flut: 3 + 4 * hash(i, 20),
			front: false,
			i,
			rad: 0,
			spin: (hash(i, 15) > 0.5 ? 1 : -1) * (180 + 360 * hash(i, 16)),
			sway: 14 + hash(i, 14) * 22,
			x0: (8 + hash(i, 11) * 374) / BOARD.w,
		})
	),
];

export const SPARKLES = [
	{ ph: 0, r: 0.07, turn: 0.1 },
	{ ph: 0.35, r: 0.05, turn: 0.32 },
	{ ph: 0.7, r: 0.06, turn: 0.58 },
	{ ph: 0.2, r: 0.045, turn: 0.8 },
	{ ph: 0.55, r: 0.055, turn: 0.93 },
] as const;

const RING_N = 14;
export const RING = Array.from({ length: RING_N }, (_, i) => {
	const a = (i / RING_N) * TAU + 0.3;
	const reach = 80 + ((i * 37) % 50);
	return {
		col: i % 3 === 1 ? RING_SPARK.orange : RING_SPARK.gold,
		dx: Math.cos(a) * reach,
		dy: Math.sin(a) * reach * 0.8,
		s: 5 + (i % 3) * 3,
	};
});
export const NE = 10;
export const NP = 8;

export const PH = { badge: 1, ms: 0 } as const;
export const EV = {
	close: 6,
	faced: 5,
	idle: 7,
	land: 4,
	roll: 1,
	today: 2,
	token: 3,
} as const;
export const MODE = { free: 1, none: 0, snap: 2 } as const;

export interface Eng {
	at: number;
	drag: boolean;
	dragFrom: number;
	from: number;
	goal: number;
	la: number;
	lm: number;
	mode: number;
	now: number;
	phase: number;
	rain: boolean;
	rm: boolean;
	spin: number;
	step: number;
	ta: number;
	tc: number;
	tm: number;
	to: number;
	tp: number;
	tu: number;
	turned: boolean;
	tx: number;
	v: number;
}

export const CLOCK_START = 100_000;

export function freshEng(hasMs: boolean, rm: boolean): Eng {
	return {
		at: 0,
		drag: false,
		dragFrom: 0,
		from: 0,
		goal: 0,
		la: -1,
		lm: -1,
		mode: MODE.none,
		now: CLOCK_START,
		phase: hasMs ? PH.ms : PH.badge,
		rain: true,
		rm,
		spin: 0,
		step: 0,
		ta: hasMs ? -1 : CLOCK_START,
		tc: -1,
		tm: hasMs ? CLOCK_START : -1,
		to: -1,
		tp: -1,
		tu: -1,
		turned: false,
		tx: -1,
		v: 0,
	};
}

export function age(e: Eng, t: number) {
	"worklet";
	return t < 0 ? -1 : e.now - t;
}

export function busy(e: Eng) {
	"worklet";
	if (e.tc >= 0 || e.drag || e.mode !== MODE.none) {
		return true;
	}
	if (e.phase === PH.ms) {
		const m = age(e, e.tm);
		if (e.rm) {
			return m < REDUCED_MS;
		}
		return m < MS_STOP || (e.tp >= 0 && e.now - e.tp < PUFF_MS);
	}
	const a = age(e, e.ta);
	if (a < 0) {
		return true;
	}
	if (e.to >= 0 && e.now - e.to < OUT_MS + 60) {
		return true;
	}
	if (e.rm) {
		return a < REDUCED_MS;
	}
	if (e.tx >= 0 && e.now - e.tx < X_MS) {
		return true;
	}
	if (e.tu >= 0 && e.now - e.tu < BURST_LAST) {
		return true;
	}
	return a < (e.rain ? FALL_STOP : RV.hint + 500);
}

export function coinAt(e: Eng, g: Geo) {
	"worklet";
	const a = age(e, e.ta);
	const { rm } = e;
	const yp = rm ? 1 : fs(a / 1000, DROP.w, DROP.z);
	let cy = lerp(DROP.from + g.dy, g.hy, yp);
	let scale = rm
		? 1
		: GROW.from + (1 - GROW.from) * fs(a / 1000, GROW.w, GROW.z);
	let op = a < 0 ? 0 : 1;
	if (rm) {
		op = clamp(a / REDUCED_FADE_MS);
	}
	const spin = (rm ? 0 : TAU * fs(a / 1000, TURN.w, TURN.z)) + e.spin;
	let tiltX = 0;
	let tiltY = 0;
	if (!rm) {
		tiltX = TILT.amp * Math.sin(Math.PI * clamp(a / TILT.ms));
		if (a > SWAY.from && !e.drag) {
			const sw = Math.min(1, (a - SWAY.from) / SWAY.in);
			const ph = ((a - SWAY.from) / SWAY.period) * TAU;
			tiltX += SWAY.amp * Math.sin(ph) * sw;
			tiltY += SWAY.amp * Math.cos(ph) * sw;
		}
		const u = age(e, e.tu);
		if (u >= 0 && u < HOP_MS) {
			cy -= HOP * Math.sin(Math.PI * (u / HOP_MS));
		}
	}
	const close = e.tc >= 0 ? easeOut(age(e, e.tc) / CLOSE_MS) : 0;
	scale *= 1 - CLOSE_SHRINK * close;
	return { a, close, cy, op, r: HELD.r * scale, spin, tiltX, tiltY };
}

export function bandAt(fa: number, rm: boolean) {
	"worklet";
	if (rm || fa < LAND) {
		return -1;
	}
	const b = ((fa - LAND) % SHIMMER_EVERY) / BAND_MS;
	return b <= 1 ? b : -1;
}

export function bloomAt(a: number, fa: number, rm: boolean) {
	"worklet";
	if (rm) {
		return 1;
	}
	return (
		easeOut(seg(a, LAND, LAND + BLOOM_IN)) *
		(BREATH.rest + BREATH.swing * Math.sin((fa / GLOW_MS) * TAU))
	);
}

export function liftAt(m: number, rm: boolean, lifts = true) {
	"worklet";
	if (!lifts) {
		return 0;
	}
	return rm ? LIFT : LIFT * easeIO(seg(m, T.lift, T.lift + T.liftFor));
}

export function outAt(e: Eng) {
	"worklet";
	if (e.phase === PH.ms) {
		return 0;
	}
	return easeOut(age(e, e.to) / OUT_MS);
}

export function revealAt(a: number, at: number, rm: boolean) {
	"worklet";
	return rm ? clamp(a / REDUCED_FADE_MS) : easeOut(seg(a, at, at + REVEAL_MS));
}

export function shutAt(e: Eng) {
	"worklet";
	return e.tc >= 0 ? 1 - easeOut(age(e, e.tc) / CLOSE_MS) : 1;
}
