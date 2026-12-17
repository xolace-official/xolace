// Flux's full face (the kit's eyes, brows, cheeks and mouth) painted on the volume body's face
// plane, for the mood check-in. Same shapes as face-eye.tsx and face-features.tsx, in kit units
// around each eye, scaled by `k`. Worklets: run on the UI thread every frame.
import {
	PaintStyle,
	type SkCanvas,
	Skia,
	type SkPaint,
	StrokeCap,
} from "@shopify/react-native-skia";
import type { EyeStyle } from "../face-geo";
import type { Pose } from "../pose";

/** Colours as Skia colours. */
export interface FaceInks {
	blush: Float32Array;
	brow: Float32Array;
	highlight: Float32Array;
	mouth: Float32Array;
	pupil: Float32Array;
	sclera: Float32Array;
}

export interface FullFace {
	eyes: EyeStyle;
	fill: SkPaint;
	inks: FaceInks;
	stroke: SkPaint;
}

/** What one eye shows this frame. */
export interface FaceGeo {
	gx: number;
	gy: number;
	open: number;
	shape: number;
}

const EYE_RX = 8.5;
const EYE_RY = 9.5;
const PUPIL_R = 6;
const SPARKLE_PUPIL_R = 6.6;
const GLINT_R = 1.7;
const SPARKLE_GLINT_R = 2.6;
const SLEEPY_OPEN = 0.72;
const GAZE_X = 2.6;
const GAZE_Y = 2.8;
const GLINT_MIN_OPEN = 0.45;
const MOUTH_DROP = 15;
const MOUTH_HALF_WIDTH = 6.5;
const MOUTH_CURVE = 4.5;
const SHOWN = 0.01;

/** Paints for the full face, made once per look on the UI thread. */
export function fullFacePaints(): Pick<FullFace, "fill" | "stroke"> {
	"worklet";
	const fill = Skia.Paint();
	fill.setAntiAlias(true);
	const stroke = Skia.Paint();
	stroke.setAntiAlias(true);
	stroke.setStyle(PaintStyle.Stroke);
	stroke.setStrokeCap(StrokeCap.Round);
	return { fill, stroke };
}

const clamp = (v: number, lo: number, hi: number) => {
	"worklet";
	return Math.min(hi, Math.max(lo, v));
};

function ink(paint: SkPaint, color: Float32Array, alpha: number) {
	"worklet";
	paint.setColor(color);
	paint.setAlphaf(color[3] * alpha);
}

function oval(
	canvas: SkCanvas,
	cx: number,
	cy: number,
	rx: number,
	ry: number,
	p: SkPaint
) {
	"worklet";
	canvas.drawOval(Skia.XYWHRect(cx - rx, cy - ry, rx * 2, ry * 2), p);
}

function quad(canvas: SkCanvas, q: number[], width: number, p: SkPaint) {
	"worklet";
	p.setStrokeWidth(width);
	const path = Skia.PathBuilder.Make()
		.moveTo(q[0], q[1])
		.quadTo(q[2], q[3], q[4], q[5])
		.detach();
	canvas.drawPath(path, p);
}

/** One eye with its brow and cheek at (cx, cy); `side` is -1 left, 1 right. */
export function paintFaceEye(
	canvas: SkCanvas,
	at: { cx: number; cy: number; k: number; side: number },
	g: FaceGeo,
	pose: Pose,
	face: FullFace
) {
	"worklet";
	const { inks, eyes, fill, stroke } = face;
	const { side } = at;
	canvas.save();
	canvas.translate(at.cx, at.cy);
	canvas.scale(at.k, at.k);
	const cheeks = clamp(pose.cheeks, 0, 1);
	if (cheeks > SHOWN) {
		ink(fill, inks.blush, cheeks);
		oval(canvas, side * 5, 10.5, 4.5, 2.5, fill);
	}
	const openScale = eyes === "sleepy" ? SLEEPY_OPEN : 1;
	const pupilR = eyes === "sparkle" ? SPARKLE_PUPIL_R : PUPIL_R;
	const glintR = eyes === "sparkle" ? SPARKLE_GLINT_R : GLINT_R;
	const openAlpha = 1 - g.shape;
	if (openAlpha > SHOWN) {
		const ry = Math.max(0.01, EYE_RY * g.open * openScale);
		ink(fill, inks.sclera, openAlpha);
		oval(canvas, 0, 0, EYE_RX, ry, fill);
		const pry = Math.max(0.01, Math.min(pupilR, ry - 1.5));
		const px = g.gx * GAZE_X;
		ink(fill, inks.pupil, openAlpha);
		oval(canvas, px, g.gy * GAZE_Y * g.open * openScale, pupilR, pry, fill);
		if (g.open > GLINT_MIN_OPEN) {
			ink(fill, inks.highlight, openAlpha);
			canvas.drawCircle(px - 2, g.gy * GAZE_Y - 2.3, glintR, fill);
			if (eyes === "sparkle") {
				canvas.drawCircle(px + 2.2, g.gy * GAZE_Y + 1.7, 1.1, fill);
			}
		}
		if (eyes === "sleepy") {
			ink(stroke, inks.brow, openAlpha);
			const top = -ry;
			quad(
				canvas,
				[-EYE_RX, top + ry * 0.75, 0, top - ry * 0.55, EYE_RX, top + ry * 0.75],
				1.6,
				stroke
			);
		}
		const lid = clamp((0.35 - g.open) / 0.2, 0, 1) * openAlpha;
		if (lid > SHOWN) {
			ink(stroke, inks.pupil, lid);
			quad(canvas, [-EYE_RX, 0, 0, 4, EYE_RX, 0], 2, stroke);
		}
	}
	if (g.shape > SHOWN) {
		ink(stroke, inks.pupil, g.shape);
		quad(canvas, [-7.5, 2.5, 0, -6.5, 7.5, 2.5], 2.4, stroke);
	}
	const by = -14 - pose.browLift * 3.5 - side * pose.browAsym * 2.5;
	ink(stroke, inks.brow, 1);
	quad(
		canvas,
		[
			side * 5,
			by + pose.brow * 1.2,
			0,
			by - 1.6,
			-side * 5,
			by - pose.brow * 2.8,
		],
		2,
		stroke
	);
	canvas.restore();
}

/** The mouth, centred under the eyes at (cx, cy). */
export function paintFaceMouth(
	canvas: SkCanvas,
	at: { cx: number; cy: number; k: number },
	pose: Pose,
	face: FullFace
) {
	"worklet";
	const { fill, stroke, inks } = face;
	canvas.save();
	canvas.translate(at.cx, at.cy + MOUTH_DROP * at.k);
	canvas.scale(at.k, at.k);
	const open = clamp(pose.mouthOpen, 0, 1);
	if (open > SHOWN) {
		ink(fill, inks.mouth, 1);
		const w = open * 8;
		canvas.drawOval(Skia.XYWHRect(-w / 2, pose.mouth * 2, w, open * 9), fill);
	}
	const d = pose.mouth * MOUTH_CURVE;
	ink(stroke, inks.mouth, 1);
	quad(
		canvas,
		[-MOUTH_HALF_WIDTH, -d * 0.3, 0, d * 1.7, MOUTH_HALF_WIDTH, -d * 0.3],
		2.4,
		stroke
	);
	canvas.restore();
}
