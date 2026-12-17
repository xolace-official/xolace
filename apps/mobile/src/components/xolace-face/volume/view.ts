// The view math of open-bot-avatar's render.ts (MIT, © 2026 Dominik Scholz; see
// engine/LICENSE), as worklets for the UI thread. Matrices are 2D affine in SVG order
// (a b c d e f); `sk` turns one into the row-major 3×3 Skia's canvas takes.
import type { EyePlane } from "./engine/volume.ts";

export type Mat = [number, number, number, number, number, number];

export interface View {
	cP: number;
	cY: number;
	/** cos(yaw)·cos(pitch): > 0 while the front faces the viewer. */
	facing: number;
	sP: number;
	sY: number;
}

export function viewOf(yaw: number, pitch: number): View {
	"worklet";
	const cY = Math.cos(yaw);
	const cP = Math.cos(pitch);
	return { cP, cY, facing: cY * cP, sP: Math.sin(pitch), sY: Math.sin(yaw) };
}

/** Orthographic projection of the plane at depth z, pivoting on (px, py) at z = 0. */
export function planeMatrix(v: View, z: number, px: number, py: number): Mat {
	"worklet";
	return [
		v.cY,
		v.sY * v.sP,
		0,
		v.cP,
		px - v.cY * px + v.sY * z,
		py - v.cP * py - v.sY * v.sP * px - v.cY * v.sP * z,
	];
}

/** Projection of the side plane x = x0, whose local coordinates are (u = -z, y). */
export function sidePlaneMatrix(
	v: View,
	x0: number,
	px: number,
	py: number
): Mat {
	"worklet";
	return [
		-v.sY,
		v.cY * v.sP,
		0,
		v.cP,
		px + v.cY * (x0 - px),
		py - v.cP * py + v.sY * v.sP * (x0 - px),
	];
}

/** An eye's tangent plane, projected. */
export function eyeMatrix(v: View, e: EyePlane, px: number, py: number): Mat {
	"worklet";
	const m = planeMatrix(v, e.z - e.x * e.dzdx - e.y * e.dzdy, px, py);
	m[0] += v.sY * e.dzdx;
	m[1] -= v.cY * v.sP * e.dzdx;
	m[2] += v.sY * e.dzdy;
	m[3] -= v.cY * v.sP * e.dzdy;
	return m;
}

/** Whether an eye's plane faces the viewer at all. */
export function eyeVisible(v: View, e: EyePlane): boolean {
	"worklet";
	return v.sP * -e.dzdy + v.cP * (v.sY * e.dzdx + v.cY) > 1e-6;
}

/** Hop, roll (degrees) and squash about the base of the body. */
export function rootMatrix(
	lift: number,
	roll: number,
	sx: number,
	sy: number,
	bx: number,
	by: number
): Mat {
	"worklet";
	const r = (roll * Math.PI) / 180;
	const c = Math.cos(r);
	const s = Math.sin(r);
	// translate(0, lift) · translate(b) · rotate · scale · translate(-b)
	const a = c * sx;
	const b = s * sx;
	const cc = -s * sy;
	const d = c * sy;
	return [a, b, cc, d, bx - a * bx - cc * by, by - b * bx - d * by + lift];
}

export function sk(m: Mat): number[] {
	"worklet";
	return [m[0], m[2], m[4], m[1], m[3], m[5], 0, 0, 1];
}
