// Paints one frame of a volume body on the UI thread: the stack of cross-sections that faces
// the viewer, back to front, shaded darker toward the back, with the eyes on their face planes.
// The order and culling follow open-bot-avatar's render.ts (MIT, © 2026 Dominik Scholz).
import type {
	SkCanvas,
	SkColorFilter,
	SkPaint,
	SkPath,
} from "@shopify/react-native-skia";
import type { Pose } from "../pose";
import { paintEye } from "./eye-marks";
import type { FullFace } from "./full-face";
import { paintBeak } from "./paint-beak";
import type { PreparedVolume } from "./prepare";
import {
	eyeMatrix,
	planeMatrix,
	rootMatrix,
	sidePlaneMatrix,
	sk,
	viewOf,
} from "./view";
import { type EyeAt, eyesOf, paintFace } from "./volume-eyes";
import type { VolumePose } from "./volume-pose";

export interface VolumeLook {
	beak: SkPaint | null;
	body: SkPaint;
	/** The full face in place of the engine's eyes, with the face kit's pose. */
	face: FullFace | null;
	glint: SkPaint | null;
	ink: SkPaint;
	/** Washes from dark (back) to light (front), one per shade level. */
	shades: SkColorFilter[];
}

/** Which slices a size keeps, per stack (see keptAt). */
export interface Kept {
	x: number[];
	z: number[];
}

const BOX = 100;
const SLICE_SCREEN_GAP = 0.55;

/** Paint `prep` (its `paths` made on the UI thread) posed as `vp` into a `size`-point square. `pose` feeds the full face. */
export function paintVolume(
	canvas: SkCanvas,
	prep: PreparedVolume,
	paths: SkPath[],
	kept: Kept,
	vp: VolumePose,
	pose: Pose,
	look: VolumeLook,
	size: number
) {
	"worklet";
	const [px, py] = prep.pivot;
	canvas.save();
	canvas.scale(size / BOX, size / BOX);
	canvas.concat(
		sk(rootMatrix(vp.lift, vp.roll, vp.sx, vp.sy, prep.base[0], prep.base[1]))
	);
	const v = viewOf(vp.yaw, vp.pitch);
	const zStack = Math.abs(v.cY) >= Math.abs(v.sY);
	const st = zStack ? prep.z : prep.x;
	const keep = zStack ? kept.z : kept.x;

	// Which slices draw: kept at this size, not hidden behind the core, not a sub-point step.
	const sweep = Math.hypot(v.sY, v.cY * v.sP);
	const flat = Math.min(Math.abs(v.cY), Math.abs(v.cP));
	let minShift = 0;
	if (zStack) {
		minShift =
			sweep > 1e-4
				? (SLICE_SCREEN_GAP * BOX) / (size * sweep)
				: Number.POSITIVE_INFINITY;
	}
	const n = st.at.length;
	const drawn: number[] = new Array(n).fill(0);
	let count = 0;
	let part = -1;
	let lastAt = Number.NEGATIVE_INFINITY;
	for (let i = 0; i < n; i++) {
		if (st.part[i] !== part) {
			part = st.part[i];
			lastAt = Number.NEGATIVE_INFINITY;
		}
		const at = st.at[i];
		if (
			!keep[i] ||
			(zStack && st.inset[i] > 0 && Math.abs(at) * sweep <= st.inset[i] * flat)
		) {
			continue;
		}
		if (minShift > 0) {
			if (st.essential[i] !== 1 && at - lastAt < minShift) {
				continue;
			}
			lastAt = at;
		}
		drawn[i] = 1;
		count += 1;
	}

	const k = zStack ? v.facing : -v.sY * v.cP;
	const order = k >= 0 ? st.rising : st.falling;
	const eyes = eyesOf(prep, vp, v, zStack);
	const inline = look.face === null;
	let next = 0;
	const paintEyeAt = (eye: EyeAt) => {
		canvas.save();
		canvas.concat(sk(eyeMatrix(v, prep.eyes.planes[eye.idx], px, py)));
		paintEye(canvas, eye.spot, look.ink, look.glint);
		canvas.restore();
	};
	let rank = 0;
	const levels = look.shades.length - 1;
	for (const i of order) {
		if (drawn[i] !== 1) {
			continue;
		}
		const depth = k * st.at[i];
		while (inline && next < eyes.length && eyes[next].depth < depth) {
			paintEyeAt(eyes[next]);
			next += 1;
		}
		let t: number;
		if (count < 2) {
			t = 0.5;
		} else {
			t = rank / (count - 1);
			rank += 1;
		}
		look.body.setColorFilter(look.shades[Math.round(t * levels)]);
		canvas.save();
		canvas.concat(
			sk(
				zStack
					? planeMatrix(v, st.at[i], px, py)
					: sidePlaneMatrix(v, st.at[i], px, py)
			)
		);
		canvas.drawPath(paths[st.path[i]], look.body);
		canvas.restore();
	}
	while (inline && next < eyes.length) {
		paintEyeAt(eyes[next]);
		next += 1;
	}
	// The full face goes over the whole body, on each eye's plane, so it turns with the body;
	// the mouth (or the beak) rides the front eye.
	const front = eyes.length > 0 ? eyes.at(-1) : null;
	for (const eye of eyes) {
		if (look.face === null && !(look.beak && eye === front)) {
			continue;
		}
		canvas.save();
		canvas.concat(sk(eyeMatrix(v, prep.eyes.planes[eye.idx], px, py)));
		if (look.face) {
			paintFace(
				canvas,
				prep,
				eye,
				eye === front && !look.beak,
				pose,
				look.face
			);
		}
		if (look.beak && eye === front) {
			paintBeak(canvas, prep.eyes.centers, look.beak);
		}
		canvas.restore();
	}
	canvas.restore();
}
