import { TAU } from "../first-run-motion";
import { type DotGrid, GRIDS, WORN_OUT } from "./dot-grids";

/** Every formation is the same dots somewhere else, so there is one count for all of them. */
export const DOTS = 1610;

/** Numbers kept per dot in a formation: where it goes, its colour and size, and its part. */
export const STRIDE = 8;
export const AT = { b: 4, g: 3, part: 6, r: 2, radius: 5, x: 0, y: 1, z: 7 };

/** What a dot belongs to, for the formations whose parts move differently. */
export const PART = { body: 0, fire: 1, right: 2, you: 3 } as const;

export const SHAPE = {
	beside: 7,
	crowd: 5,
	flux: 1,
	pair: 6,
	tangle: 2,
	vent: 4,
	wordmark: 0,
	wornOut: 3,
} as const;
export type Shape = (typeof SHAPE)[keyof typeof SHAPE];

interface Dot {
	c: readonly [number, number, number];
	part: number;
	r: number;
	x: number;
	y: number;
	/** The tangle's phase along its thread, or when a figure in the crowd lights up (s). */
	z: number;
}

interface Cell extends Dot {
	col: number;
	row: number;
}

const MID = 195;
const CHAR_0 = 48;
const HEX = 16;
const HEX_TO_BYTE = 17;
const COLOUR_CHARS = 5;
const PLAIN_CHARS = 2;
/** A dot fills this much of its grid step, so the gaps read as dots and not as pixels. */
const DOT_FILL = 0.385;

/** A grid's dots on the board: `step` points apart, from the top left at `left`, `top`. */
function place(
	grid: DotGrid,
	step: number,
	left: number,
	top: number,
	edit?: (cell: Cell) => Partial<Dot>
): Dot[] {
	const plain = grid === WORN_OUT;
	const size = plain ? PLAIN_CHARS : COLOUR_CHARS;
	const channel = (i: number) =>
		plain ? 0 : Number.parseInt(grid.d[i], HEX) * HEX_TO_BYTE;
	const dots: Dot[] = [];
	for (let k = 0; k < grid.d.length; k += size) {
		const col = grid.d.charCodeAt(k) - CHAR_0;
		const row = grid.d.charCodeAt(k + 1) - CHAR_0;
		const cell: Cell = {
			c: [channel(k + 2), channel(k + 3), channel(k + 4)],
			col,
			part: PART.body,
			r: step * DOT_FILL,
			row,
			x: left + col * step,
			y: top + row * step,
			z: 0,
		};
		dots.push(edit ? { ...cell, ...edit(cell) } : cell);
	}
	return dots;
}

const centred = (grid: DotGrid, step: number, mid = MID) =>
	mid - (grid.w * step) / 2;

/** `c` pulled towards `to`, keeping how light the picture was there. */
function tint(c: Dot["c"], to: Dot["c"], amount: number): Dot["c"] {
	const light = (c[0] * 0.3 + c[1] * 0.55 + c[2] * 0.15) / 200;
	const mix = (i: 0 | 1 | 2) =>
		Math.min(255, c[i] * (1 - amount) + to[i] * (0.45 + 0.6 * light) * amount);
	return [mix(0), mix(1), mix(2)];
}

const wordmark = () =>
	place(
		GRIDS.wordmark,
		5.7,
		centred(GRIDS.wordmark, 5.7),
		268 - (GRIDS.wordmark.h * 5.7) / 2
	);

const flux = () =>
	place(GRIDS.flux, 6.25, centred(GRIDS.flux, 6.25), 88, (o) => ({
		part:
			o.row > 45 && o.col > 10 && o.col < 25 && o.c[0] > 220 && o.c[2] < 190
				? PART.fire
				: PART.body,
	}));

/** One long thread, knotted: how it feels before there is a word for it. */
const tangle = (): Dot[] =>
	Array.from({ length: DOTS }, (_, i) => {
		const v = i / DOTS;
		const u = v * TAU * 7;
		return {
			c: [120 + 90 * v, 205, 235 - 30 * v],
			part: PART.body,
			r: 1.5,
			x:
				MID +
				Math.sin(u * 1.13 + 1) * 96 * (0.55 + 0.45 * Math.sin(v * 9)) +
				Math.sin(u * 2.71) * 44,
			y:
				286 +
				Math.cos(u * 1.37) * 100 * (0.6 + 0.4 * Math.cos(v * 13)) +
				Math.cos(u * 3.3) * 34,
			z: u,
		};
	});

const wornOut = () =>
	place(WORN_OUT, 5.1, centred(WORN_OUT, 5.1), 192, (o) => {
		const q = o.col / WORN_OUT.w;
		return { c: [150 + 60 * q, 235 - 20 * q, 240], r: 2.05 };
	});

const vent = () => place(GRIDS.vent, 7.4, centred(GRIDS.vent, 7.4), 108);

/** Seven campers, each by a fire of their own: where, how big and what colour. */
const CAMPERS: readonly (readonly [
	x: number,
	top: number,
	step: number,
	colour?: Dot["c"],
])[] = [
	[195, 318, 6.6],
	[96, 268, 5.1, [185, 160, 255]],
	[294, 268, 5.1, [130, 220, 205]],
	[46, 176, 3.9, [255, 170, 120]],
	[146, 160, 3.9, [255, 150, 190]],
	[246, 160, 3.9, [140, 190, 255]],
	[344, 176, 3.9, [255, 215, 130]],
];
const crowd = () =>
	CAMPERS.flatMap(([x, top, step, colour], n) =>
		place(GRIDS.mini, step, x - 6.5 * step, top, (o) => {
			const fire = o.row > 17 && Math.abs(o.col - 6) < 2.6;
			const mix = (i: 0 | 1 | 2) =>
				colour && !fire ? o.c[i] * 0.35 + colour[i] * 0.65 : o.c[i];
			return {
				c: [mix(0), mix(1), mix(2)],
				part: fire ? PART.fire : PART.body,
				r: step * 0.4,
				z: 0.35 + n * 0.32,
			};
		})
	);

const pair = () =>
	place(GRIDS.pair, 7.6, centred(GRIDS.pair, 7.6), 142, (o) => ({
		part: o.col > 23 ? PART.right : PART.body,
	}));

const YOU: Dot["c"] = [196, 172, 255];
const SEAT_STEP = 6.1;
/** Flux by the fire, and beside Flux a place that is yours. */
const beside = () => [
	...place(
		GRIDS.beside,
		SEAT_STEP,
		centred(GRIDS.beside, SEAT_STEP, 104),
		126,
		(o) => ({
			part:
				o.row > 34 && Math.abs(o.col - 13) < 5 && o.c[0] > 215 && o.c[2] < 190
					? PART.fire
					: PART.body,
		})
	),
	...place(
		GRIDS.you,
		SEAT_STEP,
		centred(GRIDS.you, SEAT_STEP, 288),
		126 + 3 * SEAT_STEP,
		(o) => ({ c: tint(o.c, YOU, 0.78), part: PART.you })
	),
];

/**
 * A picture as exactly `DOTS` dots, left to right. The order is what makes a change of
 * picture sweep across: dot 1 is on the left in every one. A picture with fewer places
 * stacks several dots on one.
 */
function pack(dots: Dot[]): Float32Array {
	const order = [...dots].sort((a, b) => a.x + a.y * 0.12 - (b.x + b.y * 0.12));
	const out = new Float32Array(DOTS * STRIDE);
	for (let i = 0; i < DOTS; i++) {
		const o = order[Math.floor(((i + 0.5) / DOTS) * order.length)];
		out.set([o.x, o.y, o.c[0], o.c[1], o.c[2], o.r, o.part, o.z], i * STRIDE);
	}
	return out;
}

const DRAWN: Record<Shape, () => Dot[]> = {
	[SHAPE.beside]: beside,
	[SHAPE.crowd]: crowd,
	[SHAPE.flux]: flux,
	[SHAPE.pair]: pair,
	[SHAPE.tangle]: tangle,
	[SHAPE.vent]: vent,
	[SHAPE.wordmark]: wordmark,
	[SHAPE.wornOut]: wornOut,
};

export const formation = (shape: Shape) => pack(DRAWN[shape]());
