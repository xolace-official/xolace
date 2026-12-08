// The owl's beak, painted on the face plane under the eyes. It can't be part of the outline: a
// small front piece sits inside the body's depth and the body hides it. It starts under the
// happy arcs' inner ends, so it never jumps when the eyes change. Worklet, every frame.
import { type SkCanvas, Skia, type SkPaint } from "@shopify/react-native-skia";
import { beakShape } from "./beak-shape";
import type { Point } from "./prepare";

export function paintBeak(
	canvas: SkCanvas,
	centers: [Point, Point],
	paint: SkPaint
) {
	"worklet";
	const b = beakShape(centers);
	const path = Skia.PathBuilder.Make()
		.moveTo(b.x - b.half, b.top + b.lip)
		.quadTo(b.x, b.top - b.lip / 3, b.x + b.half, b.top + b.lip)
		.quadTo(b.x + b.pull, b.shoulder, b.x, b.tip)
		.quadTo(b.x - b.pull, b.shoulder, b.x - b.half, b.top + b.lip)
		.close()
		.detach();
	canvas.drawPath(path, paint);
}
