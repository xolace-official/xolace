// PROTOTYPE (proto/flux-volume): the owl's beak, painted on the face plane between the eyes.
// It can't be a part of the outline: a small front piece sits inside the body's depth and the
// body hides it. Narrow, long and warm, so it reads as a beak and not as a cat's nose.
import { type SkCanvas, Skia } from "@shopify/react-native-skia";
import type { AvatarDefinition } from "./engine/types.ts";
import { eyeCenters } from "./engine/validate.ts";

export type BeakAt = { x: number; top: number; w: number; h: number };

const BEAKED = new Set(["owl", "owl-face"]);
/**
 * Face units below the eye centres where the beak starts. Happy eyes are arcs whose inner ends
 * (round caps included) reach about 4 below the centres and nearly meet in the middle, so the
 * beak starts under them: one place for every mood, so it never jumps when the eyes change.
 */
const DROP = 6;
const WIDTH = 5;
const LENGTH = 8;
const LIP = 1.5;
const POINT_PULL = 0.35;
const POINT_AT = 0.7;

/** Where a body's beak goes, or null when the body has none. */
export function beakFor(def: AvatarDefinition): BeakAt | null {
	if (!BEAKED.has(def.id)) {
		return null;
	}
	const [[ax, ay], [bx, by]] = eyeCenters(def.eyes);
	return { h: LENGTH, top: (ay + by) / 2 + DROP, w: WIDTH, x: (ax + bx) / 2 };
}

const paint = Skia.Paint();
paint.setAntiAlias(true);

/** Paint the beak in the face-plane coordinates the caller has set up. */
export function paintBeak(canvas: SkCanvas, at: BeakAt, color: string) {
	const { x, top, w, h } = at;
	const half = w / 2;
	const path = Skia.PathBuilder.Make()
		.moveTo(x - half, top + LIP)
		.quadTo(x, top - LIP / 3, x + half, top + LIP)
		.quadTo(x + w * POINT_PULL, top + h * POINT_AT, x, top + h)
		.quadTo(x - w * POINT_PULL, top + h * POINT_AT, x - half, top + LIP)
		.close()
		.detach();
	paint.setColor(Skia.Color(color));
	canvas.drawPath(path, paint);
}
