// The engine's eyes (open-bot-avatar's eyes.ts, MIT, © 2026 Dominik Scholz) as UI-thread
// drawing: the plain pill, the happy arc, and on the way between them one outline mixed point
// by point, so the eyes morph instead of swapping. The waiting slit is left out.
import {
	PaintStyle,
	type SkCanvas,
	Skia,
	type SkPaint,
	StrokeCap,
} from "@shopify/react-native-skia";

/** One eye this frame, face units: neutral centre and size, gaze, lids and look. */
export interface EyeSpot {
	/** 0 the pill, 1 the happy arc. */
	arc: number;
	h: number;
	/** Pill height after blink and squint, and how far that moves it down. */
	open: number;
	shift: number;
	w: number;
	x: number;
	y: number;
}

const ARC_HALF_WIDTH = 0.72;
const ARC_BASE = 0.1;
const ARC_PEAK = 0.42;
const ARC_STROKE = 0.6;
const STEPS = 40;
const SIDE = 6;
const EDGE = 8;
const SETTLED = 0.001;
const GLINT_X = 0.62;
const GLINT_Y = 0.28;
const GLINT_R = 0.22;

type Pt = [number, number];

function sweep(
	cx: number,
	cy: number,
	r: number,
	from: number,
	to: number,
	n: number,
	out: Pt[]
) {
	"worklet";
	for (let i = 0; i <= n; i++) {
		const a = from + ((to - from) * i) / n;
		out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
	}
}

function pillOutline(cx: number, cy: number, w: number, h: number): Pt[] {
	"worklet";
	const r = Math.min(w, h) / 2;
	const fx = w / 2 - r;
	const fy = h / 2 - r;
	const q = Math.PI / 2;
	const out: Pt[] = [[cx, cy - h / 2]];
	sweep(cx + fx, cy - fy, r, -q, 0, SIDE, out);
	sweep(cx + fx, cy + fy, r, 0, q, SIDE, out);
	sweep(cx - fx, cy + fy, r, q, 2 * q, SIDE, out);
	sweep(cx - fx, cy - fy, r, 2 * q, 3 * q, SIDE, out);
	return out;
}

/** A point on the arc's centre line at s (0 left end, 1 right end), and its upward normal. */
function arcAt(e: EyeSpot, s: number): [number, number, number, number] {
	"worklet";
	const hw = e.w * ARC_HALF_WIDTH;
	const base = e.y + e.h * ARC_BASE;
	const peak = e.y - e.h * ARC_PEAK;
	const m = 1 - s;
	const tx = 2 * hw;
	const ty = 2 * (2 * s - 1) * (base - peak);
	const len = Math.hypot(tx, ty);
	return [
		e.x + hw * (2 * s - 1),
		(m * m + s * s) * base + 2 * m * s * peak,
		ty / len,
		-tx / len,
	];
}

function arcOutline(e: EyeSpot): Pt[] {
	"worklet";
	const r = (e.w * ARC_STROKE) / 2;
	const out: Pt[] = [];
	const edge = (from: number, to: number, side: number) => {
		for (let i = 0; i <= EDGE; i++) {
			const [x, y, nx, ny] = arcAt(e, from + ((to - from) * i) / EDGE);
			out.push([x + nx * r * side, y + ny * r * side]);
		}
	};
	const end = (s: number) => {
		const [x, y, nx, ny] = arcAt(e, s);
		const up = Math.atan2(ny, nx);
		const from = s === 1 ? up : up + Math.PI;
		sweep(x, y, r, from, from + Math.PI, EDGE, out);
	};
	edge(0.5, 1, 1);
	end(1);
	edge(1, 0, -1);
	end(0);
	edge(0, 0.5, 1);
	return out;
}

/** `count` points at even steps along a closed polyline, added into `into` by `weight`. */
function resampleInto(pts: Pt[], weight: number, into: Pt[]) {
	"worklet";
	const n = pts.length;
	const at: number[] = [0];
	for (let i = 0; i < n; i++) {
		const a = pts[i];
		const b = pts[(i + 1) % n];
		at.push(at[i] + Math.hypot(b[0] - a[0], b[1] - a[1]));
	}
	const total = at[n];
	let i = 0;
	for (let k = 0; k < STEPS; k++) {
		const s = (k / STEPS) * total;
		while (i < n - 1 && at[i + 1] < s) {
			i += 1;
		}
		const a = pts[i];
		const b = pts[(i + 1) % n];
		const u = at[i + 1] > at[i] ? (s - at[i]) / (at[i + 1] - at[i]) : 0;
		into[k][0] += (a[0] + (b[0] - a[0]) * u) * weight;
		into[k][1] += (a[1] + (b[1] - a[1]) * u) * weight;
	}
}

function morph(canvas: SkCanvas, e: EyeSpot, paint: SkPaint) {
	"worklet";
	const pts: Pt[] = [];
	for (let k = 0; k < STEPS; k++) {
		pts.push([0, 0]);
	}
	resampleInto(pillOutline(e.x, e.y + e.shift, e.w, e.open), 1 - e.arc, pts);
	resampleInto(arcOutline(e), e.arc, pts);
	const mid = (k: number): Pt => {
		const a = pts[k % STEPS];
		const b = pts[(k + 1) % STEPS];
		return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
	};
	const path = Skia.PathBuilder.Make();
	const start = mid(STEPS - 1);
	path.moveTo(start[0], start[1]);
	for (let k = 0; k < STEPS; k++) {
		const m = mid(k);
		path.quadTo(pts[k][0], pts[k][1], m[0], m[1]);
	}
	path.close();
	canvas.drawPath(path.detach(), paint);
}

/** Paint one eye in its face plane (the caller has set the plane's matrix). */
export function paintEye(
	canvas: SkCanvas,
	e: EyeSpot,
	ink: SkPaint,
	glint: SkPaint | null
) {
	"worklet";
	if (e.arc >= 1 - SETTLED) {
		const hw = e.w * ARC_HALF_WIDTH;
		const base = e.y + e.h * ARC_BASE;
		const path = Skia.PathBuilder.Make()
			.moveTo(e.x - hw, base)
			.quadTo(e.x, e.y - e.h * ARC_PEAK, e.x + hw, base)
			.detach();
		ink.setStyle(PaintStyle.Stroke);
		ink.setStrokeWidth(e.w * ARC_STROKE);
		ink.setStrokeCap(StrokeCap.Round);
		canvas.drawPath(path, ink);
		ink.setStyle(PaintStyle.Fill);
		return;
	}
	if (e.arc > SETTLED) {
		morph(canvas, e, ink);
		return;
	}
	const x = e.x - e.w / 2;
	const y = e.y + e.shift - e.open / 2;
	const r = Math.min(e.w, e.open) / 2;
	canvas.drawRRect(Skia.RRectXY(Skia.XYWHRect(x, y, e.w, e.open), r, r), ink);
	if (glint && e.open > e.w) {
		canvas.drawCircle(
			x + e.w * GLINT_X,
			y + e.open * GLINT_Y,
			e.w * GLINT_R,
			glint
		);
	}
}
