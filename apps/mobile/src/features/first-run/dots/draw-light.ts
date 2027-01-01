import { type SkCanvas, Skia, TileMode } from "@shopify/react-native-skia";
import { lerp } from "../first-run-motion";
import { css, GLOW_COLORS, type RGB } from "../first-run-palette";
import { offSeat, type SEng, seatedIn } from "../story/story-scene";
import { type DotSim, SEAT_PT } from "./dot-sim";

function drawGlow(
	c: SkCanvas,
	x: number,
	y: number,
	reach: number,
	color: RGB,
	a: number
) {
	"worklet";
	if (a <= 0.003) {
		return;
	}
	const paint = Skia.Paint();
	paint.setShader(
		Skia.Shader.MakeRadialGradient(
			{ x, y },
			reach,
			[
				Skia.Color(css(color, a)),
				Skia.Color(css(color, a * 0.32)),
				Skia.Color(css(color, 0)),
			],
			[0, 0.47, 1],
			TileMode.Clamp
		)
	);
	c.drawCircle(x, y, reach, paint);
}

export function drawLight(c: SkCanvas, e: SEng, sim: DotSim) {
	"worklet";
	const [x, y, reach, r, g, b, a] = sim.light.glow;
	const t = e.rm ? 0 : (e.now - e.t0) / 1000;
	const pulse = 1 + 0.05 * Math.sin(t * 1.5) + 0.25 * e.vent;
	drawGlow(c, x, y, reach * pulse, [r, g, b], a + 0.14 * e.vent * a);
	const atSeat = 1 - offSeat(e);
	if (atSeat <= 0) {
		return;
	}
	const on = seatedIn(e);
	const waiting = 0.09 + 0.03 * Math.sin(t * 2.6);
	drawGlow(
		c,
		SEAT_PT.x,
		SEAT_PT.y + 8,
		150 + 60 * on,
		on > 0 ? GLOW_COLORS.yours : GLOW_COLORS.seat,
		lerp(waiting, 0.34, on) * atSeat
	);
}
