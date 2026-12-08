// PROTOTYPE (proto/flux-volume): Flux's full face (the face kit's eyes, brows, cheeks and mouth)
// painted imperatively on a volume body's face plane. Same shapes as face-eye.tsx and
// face-features.tsx, in kit units around each eye, scaled by `k`.
import {
	PaintStyle,
	type SkCanvas,
	Skia,
	StrokeCap,
} from "@shopify/react-native-skia";
import { clamp, type EyeStyle, type FeatureColors } from "../face-geo";

/** What the face shows this frame: the kit's pose fields the drawing reads. */
export type FaceGeo = {
	asym: number;
	brow: number;
	cheeks: number;
	gx: number;
	gy: number;
	lift: number;
	mouth: number;
	mouthOpen: number;
	open: number;
	shape: number;
};

export type FaceStyle = { colors: FeatureColors; eyes: EyeStyle };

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

const fill = Skia.Paint();
fill.setAntiAlias(true);
const stroke = Skia.Paint();
stroke.setAntiAlias(true);
stroke.setStyle(PaintStyle.Stroke);
stroke.setStrokeCap(StrokeCap.Round);

const oval = (
	canvas: SkCanvas,
	cx: number,
	cy: number,
	rx: number,
	ry: number
) => canvas.drawOval(Skia.XYWHRect(cx - rx, cy - ry, rx * 2, ry * 2), fill);

function use(paint: typeof fill, color: string, alpha = 1) {
	paint.setColor(Skia.Color(color));
	paint.setAlphaf(paint.getAlphaf() * alpha);
}

function quad(
	canvas: SkCanvas,
	from: [number, number],
	via: [number, number],
	to: [number, number],
	width: number
) {
	stroke.setStrokeWidth(width);
	const p = Skia.PathBuilder.Make();
	p.moveTo(from[0], from[1]);
	p.quadTo(via[0], via[1], to[0], to[1]);
	canvas.drawPath(p.detach(), stroke);
}

/** One eye with its brow and cheek, centred on (cx, cy); `side` is -1 left, 1 right. */
export function paintKitEye(
	canvas: SkCanvas,
	at: { cx: number; cy: number; k: number; side: number },
	g: FaceGeo,
	style: FaceStyle
) {
	const { colors, eyes } = style;
	const { side } = at;
	canvas.save();
	canvas.translate(at.cx, at.cy);
	canvas.scale(at.k, at.k);

	if (g.cheeks > 0.01) {
		use(fill, colors.blush, g.cheeks);
		oval(canvas, side * 5, 10.5, 4.5, 2.5);
	}

	const openScale = eyes === "sleepy" ? SLEEPY_OPEN : 1;
	const pupilR = eyes === "sparkle" ? SPARKLE_PUPIL_R : PUPIL_R;
	const glintR = eyes === "sparkle" ? SPARKLE_GLINT_R : GLINT_R;
	const openAlpha = 1 - g.shape;
	if (openAlpha > 0.01) {
		const ry = Math.max(0.01, EYE_RY * g.open * openScale);
		use(fill, colors.sclera, openAlpha);
		oval(canvas, 0, 0, EYE_RX, ry);
		const pry = Math.max(0.01, Math.min(pupilR, ry - 1.5));
		const px = g.gx * GAZE_X;
		const py = g.gy * GAZE_Y * g.open * openScale;
		use(fill, colors.pupil, openAlpha);
		oval(canvas, px, py, pupilR, pry);
		if (g.open > GLINT_MIN_OPEN) {
			use(fill, colors.highlight, openAlpha);
			canvas.drawCircle(px - 2, g.gy * GAZE_Y - 2.3, glintR, fill);
			if (eyes === "sparkle") {
				canvas.drawCircle(px + 2.2, g.gy * GAZE_Y + 1.7, 1.1, fill);
			}
		}
		if (eyes === "sleepy") {
			use(stroke, colors.brow, openAlpha);
			const top = -ry;
			quad(
				canvas,
				[-EYE_RX, top + ry * 0.75],
				[0, top - ry * 0.55],
				[EYE_RX, top + ry * 0.75],
				1.6
			);
		}
		const lid = clamp((0.35 - g.open) / 0.2, 0, 1) * openAlpha;
		if (lid > 0.01) {
			use(stroke, colors.pupil, lid);
			quad(canvas, [-EYE_RX, 0], [0, 4], [EYE_RX, 0], 2);
		}
	}
	if (g.shape > 0.01) {
		use(stroke, colors.pupil, g.shape);
		quad(canvas, [-7.5, 2.5], [0, -6.5], [7.5, 2.5], 2.4);
	}

	const by = -14 - g.lift * 3.5 - side * g.asym * 2.5;
	use(stroke, colors.brow);
	quad(
		canvas,
		[side * 5, by + g.brow * 1.2],
		[0, by - 1.6],
		[-side * 5, by - g.brow * 2.8],
		2
	);
	canvas.restore();
}

/** The mouth, centred under the eyes at (cx, eyeY). */
export function paintKitMouth(
	canvas: SkCanvas,
	at: { cx: number; cy: number; k: number },
	g: FaceGeo,
	style: FaceStyle
) {
	canvas.save();
	canvas.translate(at.cx, at.cy + MOUTH_DROP * at.k);
	canvas.scale(at.k, at.k);
	const open = clamp(g.mouthOpen, 0, 1);
	if (open > 0.01) {
		use(fill, style.colors.mouth);
		const w = open * 8;
		const h = open * 9;
		canvas.drawOval(Skia.XYWHRect(-w / 2, g.mouth * 2, w, h), fill);
	}
	const d = g.mouth * MOUTH_CURVE;
	use(stroke, style.colors.mouth);
	quad(
		canvas,
		[-MOUTH_HALF_WIDTH, -d * 0.3],
		[0, d * 1.7],
		[MOUTH_HALF_WIDTH, -d * 0.3],
		2.4
	);
	canvas.restore();
}
