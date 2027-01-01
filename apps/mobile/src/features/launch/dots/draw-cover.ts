import {
	type SkCanvas,
	Skia,
	type SkPaint,
	TileMode,
} from "@shopify/react-native-skia";
import {
	BLUE,
	GREEN,
	LATE,
	LOOSE,
	LOOSE_BOX,
	looseScale,
	placeLoose,
	RADIUS,
	RED,
} from "@/lib/loose-dots/loose-dots";
import type { LaunchLanding, SkyBody } from "../launch-model";
import { TO_FIRST_RUN, TO_SKY } from "./cover-times";
import { CLEAR } from "./launch-palette";

const BYTE = 255;
/** A dot as it lands: its size, and how far its path bows to the side on the way. */
const LANDED_R = 2.6;
const BOW = { x: 37, y: 11.5 } as const;
/** The dark ground's first reach on the way to the first run: past every dot. */
const SPREAD_FROM = 260;
const PREMUL = 1;
const SHADOW_EDGE = 0.4;

export interface Scene {
	dots: Float32Array;
	/** Seconds the dots have been drifting. */
	drift: number;
	ending: LaunchLanding | null;
	ground: readonly [number, number, number];
	height: number;
	/** Seconds since the cover started to leave: 0 until then. */
	left: number;
	/** The cloud's scale in the still picture. */
	rest: number;
	width: number;
}

function part(t: number, span: { from: number; take: number }) {
	"worklet";
	return Math.min(1, Math.max(0, (t - span.from) / span.take));
}

function smooth(t: number) {
	"worklet";
	return t * t * (3 - 2 * t);
}

function easeOut(t: number) {
	"worklet";
	return 1 - (1 - t) ** 3;
}

function mix(a: number, b: number, t: number) {
	"worklet";
	return a + (b - a) * t;
}

/**
 * The cover's ground with a soft-edged hole in it `reach` from `x`, `y`, where the app
 * shows through by `open`, 0 to 1.
 */
function drawGround(
	c: SkCanvas,
	{ ground, height, width }: Scene,
	hole: { open: number; reach: number; x: number; y: number }
) {
	"worklet";
	const paint = Skia.Paint();
	const [r, g, b] = ground;
	const solid = Float32Array.of(r / BYTE, g / BYTE, b / BYTE, 1);
	if (hole.open <= 0 || hole.reach <= 0) {
		paint.setColor(solid);
	} else {
		const clear = Float32Array.of(r / BYTE, g / BYTE, b / BYTE, 1 - hole.open);
		paint.setShader(
			Skia.Shader.MakeRadialGradient(
				{ x: hole.x, y: hole.y },
				hole.reach,
				[clear, clear, solid],
				[0, 0.7, 1],
				TileMode.Clamp
			)
		);
	}
	c.drawRect(Skia.XYWHRect(0, 0, width, height), paint);
}

/** The moon's colour outside its shadow, which slides in from `far` times its place. */
function crescent(
	color: string,
	cut: { dx: number; dy: number },
	r: number,
	far: number
) {
	"worklet";
	const lit = Skia.Color(color);
	const shade = Float32Array.of(lit[0] ?? 0, lit[1] ?? 0, lit[2] ?? 0, 0);
	return Skia.Shader.MakeRadialGradient(
		{ x: cut.dx * far, y: cut.dy * far },
		r + SHADOW_EDGE,
		[shade, lit],
		[(r - SHADOW_EDGE) / (r + SHADOW_EDGE), 1],
		TileMode.Clamp
	);
}

/** The body the dots have landed as, `grown` 0 to 1, drawn as Today's sky draws it. */
function drawBody(c: SkCanvas, body: SkyBody, grown: number, alpha: number) {
	"worklet";
	const { cut, halo, haloR, inner, light, outer, r, x, y } = body;
	c.save();
	c.translate(x, y);
	c.scale(grown, grown);
	const glow = Skia.Paint();
	glow.setShader(
		Skia.Shader.MakeRadialGradient(
			{ x: 0, y: 0 },
			haloR,
			[Skia.Color(halo), Skia.Color(CLEAR)],
			null,
			TileMode.Clamp,
			undefined,
			PREMUL
		)
	);
	glow.setAlphaf(alpha * Math.min(1, Math.max(0, (grown - 0.6) / 0.4)));
	c.drawCircle(0, 0, haloR, glow);
	const disc = Skia.Paint();
	disc.setShader(
		cut
			? crescent(outer, cut, r, mix(3, 1, smooth(grown)))
			: Skia.Shader.MakeRadialGradient(
					{ x: light.dx, y: light.dy },
					light.reach,
					[Skia.Color(inner), Skia.Color(outer)],
					[0, light.stop],
					TileMode.Clamp
				)
	);
	disc.setAlphaf(alpha);
	c.drawCircle(0, 0, r, disc);
	c.restore();
}

/** Each dot where it has drifted to, or on its way to `body`. */
function drawDots(c: SkCanvas, scene: Scene, body: SkyBody | null, a: number) {
	"worklet";
	const { dots, drift, height, left, rest, width } = scene;
	const at = new Float32Array((dots.length / LOOSE) * 2);
	const scale = looseScale(drift, rest);
	placeLoose(dots, drift, scale, at);
	const paint: SkPaint = Skia.Paint();
	const to = body ? Skia.Color(body.outer) : null;
	const span = body
		? Math.hypot(body.x - width / 2, body.y - height / 2) + LOOSE_BOX / 2
		: 1;
	for (let i = 0, k = 0; k < dots.length; i += 2, k += LOOSE) {
		let x = width / 2 + (at[i] ?? 0);
		let y = height / 2 + (at[i + 1] ?? 0);
		let r = (dots[k + RADIUS] ?? 0) * scale;
		let red = (dots[k + RED] ?? 0) / BYTE;
		let green = (dots[k + GREEN] ?? 0) / BYTE;
		let blue = (dots[k + BLUE] ?? 0) / BYTE;
		if (body && to) {
			const far = Math.hypot(body.x - x, body.y - y) / span;
			const wait =
				TO_SKY.late.far * far + TO_SKY.late.own * (dots[k + LATE] ?? 0);
			const flown = part(left, { from: wait, take: TO_SKY.fly });
			if (flown >= 1) {
				continue;
			}
			const q = smooth(flown);
			const bow = Math.sin(Math.PI * q);
			x = mix(x, body.x, q) + BOW.x * bow;
			y = mix(y, body.y, q) + BOW.y * bow;
			r = mix(r, LANDED_R, q);
			red = mix(red, to[0] ?? red, q);
			green = mix(green, to[1] ?? green, q);
			blue = mix(blue, to[2] ?? blue, q);
		}
		paint.setColor(Float32Array.of(red, green, blue, a));
		c.drawCircle(x, y, r, paint);
	}
}

/** One frame of the cover: the dots, and once it's leaving, the ground they leave behind. */
export function drawCover(c: SkCanvas, scene: Scene) {
	"worklet";
	const { ending, height, left, width } = scene;
	if (left <= 0 || !ending) {
		drawDots(c, scene, null, 1);
		return;
	}
	const mid = { x: width / 2, y: height / 2 };
	const corner = Math.hypot(width, height);
	if (ending.kind === "first-run") {
		const swap = smooth(part(left, TO_FIRST_RUN.swap));
		const spread = smooth(part(left, TO_FIRST_RUN.spread));
		const reach = SPREAD_FROM + spread * corner;
		drawGround(c, scene, { ...mid, open: swap, reach });
		drawDots(c, scene, null, 1 - swap);
		return;
	}
	const { body } = ending;
	const opening = part(left, TO_SKY.open);
	drawGround(c, scene, {
		open: Math.min(1, opening * 4),
		reach: easeOut(opening) * corner * 1.45,
		x: body.x,
		y: body.y,
	});
	drawDots(c, scene, body, 1);
	const grown = easeOut(part(left, TO_SKY.sun));
	if (grown > 0) {
		drawBody(c, body, grown, 1 - part(left, TO_SKY.off));
	}
}
