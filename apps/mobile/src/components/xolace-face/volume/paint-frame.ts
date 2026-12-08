// PROTOTYPE (proto/flux-volume): paints one open-bot-avatar frame with Skia.
// The equivalent of the package's dom/paint.ts, minus its bitmap cache.
import {
	BlendMode,
	FillType,
	PaintStyle,
	type SkCanvas,
	type SkColorFilter,
	Skia,
	type SkPaint,
	type SkPath,
	type SkShader,
	StrokeCap,
	TileMode,
	vec,
} from "@shopify/react-native-skia";
import { type BeakAt, paintBeak } from "./beak";
import type { AvatarFrame, EyeMark, Matrix } from "./engine/render.ts";
import { ribbonPointsOf } from "./engine/render.ts";
import { type FaceFrame, paintFaceEye } from "./face-on-frame";

export type Look = {
	/** Body gradient top to bottom, or one colour. */
	body: string[];
	ink: string;
	/** Darken slices toward the back and lighten them toward the front. */
	shading: boolean;
	/** A glint on each eye, like Flux's glossy eyes. */
	glint: boolean;
	/** A small mouth on the face plane (rough: it borrows the left eye's plane). */
	mouth: boolean;
	/** Flux's full face from the face kit in place of the engine's eyes. */
	face: FaceFrame | null;
	/** The body's beak (the owl's), which also takes the full face's mouth's place. */
	beak: BeakAt | null;
	beakColor: string;
};

const SHADE_LEVELS = 24;
const BACK_DARK = 0.32;
const FRONT_LIGHT = 0.22;
const GLINT = "rgba(255,255,255,0.9)";
const MOUTH_DROP = 9;
const MOUTH_RADIUS = 1.6;

const paths = new Map<string, SkPath>();
const MAX_PATHS = 512;

function pathOf(d: string, evenOdd = false): SkPath {
	const key = evenOdd ? `e${d}` : d;
	let path = paths.get(key);
	if (!path) {
		if (paths.size > MAX_PATHS) {
			paths.clear();
		}
		path = Skia.Path.MakeFromSVGString(d) ?? Skia.Path.Make();
		if (evenOdd) {
			path = Skia.PathBuilder.Make()
				.addPath(path)
				.setFillType(FillType.EvenOdd)
				.detach();
		}
		paths.set(key, path);
	}
	return path;
}

const toSk = ([a, b, c, d, e, f]: Matrix) =>
	Skia.Matrix([a, c, e, b, d, f, 0, 0, 1]);

/** Black or white washes, one per shade level, made once. */
const shades: SkColorFilter[] = Array.from(
	{ length: SHADE_LEVELS + 1 },
	(_, i) => {
		const t = i / SHADE_LEVELS;
		const color =
			t < 0.5
				? `rgba(0,0,0,${(0.5 - t) * 2 * BACK_DARK})`
				: `rgba(255,255,255,${(t - 0.5) * 2 * FRONT_LIGHT})`;
		return Skia.ColorFilter.MakeBlend(Skia.Color(color), BlendMode.SrcATop);
	}
);

const shaders = new Map<string, SkShader>();
function bodyShader(colors: string[]): SkShader | null {
	if (colors.length < 2) {
		return null;
	}
	const key = colors.join();
	let shader = shaders.get(key);
	if (!shader) {
		shader = Skia.Shader.MakeLinearGradient(
			vec(30, 8),
			vec(70, 92),
			colors.map((c) => Skia.Color(c)),
			null,
			TileMode.Clamp
		);
		shaders.set(key, shader);
	}
	return shader;
}

const bodyPaint = Skia.Paint();
bodyPaint.setAntiAlias(true);
const inkPaint = Skia.Paint();
inkPaint.setAntiAlias(true);
const glintPaint = Skia.Paint();
glintPaint.setAntiAlias(true);
glintPaint.setColor(Skia.Color(GLINT));
const ribbonPaint = Skia.Paint();
ribbonPaint.setAntiAlias(true);

function paintEye(
	canvas: SkCanvas,
	mark: EyeMark,
	paint: SkPaint,
	glint: boolean
) {
	if (mark.shape === "path") {
		canvas.drawPath(pathOf(mark.d), paint);
		return;
	}
	if (mark.shape === "arc") {
		paint.setStyle(PaintStyle.Stroke);
		paint.setStrokeWidth(mark.strokeWidth);
		paint.setStrokeCap(StrokeCap.Round);
		canvas.drawPath(pathOf(mark.d), paint);
		paint.setStyle(PaintStyle.Fill);
		return;
	}
	const { x, y, width: w, height: h, radius: r } = mark;
	canvas.drawRRect(Skia.RRectXY(Skia.XYWHRect(x, y, w, h), r, r), paint);
	if (glint && h > w) {
		canvas.drawCircle(x + w * 0.62, y + h * 0.28, w * 0.22, glintPaint);
	}
}

function paintRibbon(
	canvas: SkCanvas,
	shape: Extract<AvatarFrame["shapes"][number], { kind: "ribbon" }>
) {
	const g = shape.gradient;
	ribbonPaint.setShader(
		Skia.Shader.MakeLinearGradient(
			vec(g.x1, g.y1),
			vec(g.x2, g.y2),
			g.stops.map((c) => Skia.Color(c)),
			null,
			TileMode.Clamp
		)
	);
	const pts = ribbonPointsOf(shape);
	if (pts && pts.length > 0) {
		const points = pts.map(([x, y]) => vec(x, y));
		canvas.drawPath(Skia.Path.Polygon(points, true), ribbonPaint);
	} else if (shape.d) {
		canvas.drawPath(pathOf(shape.d), ribbonPaint);
	}
}

/** Paint `frame` into a `size`-point square. */
export function paintFrame(
	canvas: SkCanvas,
	frame: AvatarFrame,
	size: number,
	look: Look
) {
	const evenOdd = new Map(frame.paths.map((p) => [p.id, p]));
	const shader = bodyShader(look.body);
	bodyPaint.setShader(shader);
	bodyPaint.setColor(Skia.Color(look.body[0] ?? frame.color));
	inkPaint.setColor(Skia.Color(look.ink));

	let slices = 0;
	let lastEye: AvatarFrame["shapes"][number] | null = null;
	for (const shape of frame.shapes) {
		if (shape.kind === "slice" && !shape.key.startsWith("mark-")) {
			slices++;
		} else if (shape.kind === "eye") {
			lastEye = shape;
		}
	}

	canvas.save();
	canvas.scale(size / 100, size / 100);
	canvas.concat(toSk(frame.root));
	let rank = 0;
	// The full face goes on top of the whole body, once its last slice is down: painted at each
	// eye's depth, the slices of a rounded front cover the middle of the mouth. It still uses each
	// eye's plane, so it turns with the body; front ribbons and marks still go over it. A beak
	// goes on the same way, on the last eye's plane.
	let facePending = look.face !== null || look.beak !== null;
	const paintFace = () => {
		facePending = false;
		for (const shape of frame.shapes) {
			if (shape.kind === "eye" && look.face) {
				canvas.save();
				canvas.concat(toSk(shape.matrix));
				paintFaceEye(
					canvas,
					frame,
					shape.key,
					shape.mark,
					look.face,
					shape === lastEye && look.beak === null
				);
				canvas.restore();
			}
		}
		if (look.beak && lastEye) {
			canvas.save();
			canvas.concat(toSk(lastEye.matrix));
			paintBeak(canvas, look.beak, look.beakColor);
			canvas.restore();
		}
	};
	for (const shape of frame.shapes) {
		const overBody =
			(shape.kind === "ribbon" && shape.front) ||
			(shape.kind === "slice" && shape.key.startsWith("mark-"));
		if (facePending && overBody) {
			paintFace();
		}
		if (shape.kind === "eye" && look.face) {
			continue;
		}
		canvas.save();
		canvas.concat(toSk(shape.matrix));
		if (shape.kind === "slice") {
			const p = evenOdd.get(shape.path);
			const isMark = shape.key.startsWith("mark-");
			const t = isMark || slices < 2 ? 0.5 : rank++ / (slices - 1);
			bodyPaint.setColorFilter(
				look.shading ? shades[Math.round(t * SHADE_LEVELS)] : null
			);
			if (p) {
				canvas.drawPath(pathOf(p.d, p.evenOdd), bodyPaint);
			}
		} else if (shape.kind === "eye") {
			paintEye(canvas, shape.mark, inkPaint, look.glint);
			if (look.mouth && shape.key === "eye-0") {
				paintMouth(canvas, frame, shape.mark);
			}
		} else {
			paintRibbon(canvas, shape);
		}
		canvas.restore();
	}
	if (facePending) {
		paintFace();
	}
	canvas.restore();
}

function paintMouth(canvas: SkCanvas, frame: AvatarFrame, left: EyeMark) {
	const [a, b] = frame.surface.eyes;
	if (!(a && b) || left.shape !== "pill") {
		return;
	}
	// Half the rest distance between the eyes, from the left eye where it looks now.
	const centerOf = (m: EyeMark) =>
		m.shape === "pill" ? m.x + m.width / 2 : Number.NaN;
	const half = (centerOf(b.mark) - centerOf(a.mark)) / 2;
	if (!Number.isFinite(half)) {
		return;
	}
	canvas.drawCircle(
		left.x + left.width / 2 + half,
		left.y + left.height / 2 + MOUTH_DROP,
		MOUTH_RADIUS,
		inkPaint
	);
}
