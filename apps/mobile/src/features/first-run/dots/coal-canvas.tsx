import {
	Canvas,
	Picture,
	type SkCanvas,
	Skia,
	TileMode,
} from "@shopify/react-native-skia";
import { StyleSheet } from "react-native";
import { type SharedValue, useDerivedValue } from "react-native-reanimated";
import { ease, easeIO, lerp, type Stage, seg } from "../first-run-motion";
import { COAL_COLORS, css } from "../first-run-palette";
import { emptyPicture, useCanvasKick } from "../stage";
import { AUTH, ageAuth, type SEng } from "../story/story-scene";
import { SEAT_PT } from "./dot-sim";

const COAL = { arc: 120, r: 23, trail: 7 } as const;
const SPARKS = { each: 28, ms: 1150, n: 16 } as const;

function spark(c: SkCanvas, x: number, y: number, r: number, a: number) {
	"worklet";
	const paint = Skia.Paint();
	paint.setColor(Skia.Color(css(COAL_COLORS.spark, a)));
	c.drawCircle(x, y, r, paint);
}

/** The coal, from the button you signed in with to your place by the fire. */
function drawCoal(c: SkCanvas, aa: number, fromY: number) {
	"worklet";
	const q = easeIO(seg(aa, AUTH.back, AUTH.seated));
	for (let k = COAL.trail; k >= 0; k--) {
		const u = Math.max(0, q - k * 0.028);
		const up = Math.sin(Math.PI * u);
		const x = lerp(195, SEAT_PT.x, u);
		const y = lerp(fromY, SEAT_PT.y, u) - COAL.arc * up;
		const size = (1 + 0.6 * up) * (1 - k * 0.1);
		if (k > 0) {
			spark(c, x, y, 4.5 * size, 0.3 * (1 - k / 8));
			continue;
		}
		const r = COAL.r * size;
		const paint = Skia.Paint();
		paint.setShader(
			Skia.Shader.MakeRadialGradient(
				{ x, y },
				r,
				[
					Skia.Color(css(COAL_COLORS.core)),
					Skia.Color(css(COAL_COLORS.hot)),
					Skia.Color(css(COAL_COLORS.halo, 0.6)),
					Skia.Color(css(COAL_COLORS.halo, 0)),
				],
				[0, 0.22, 0.42, 1],
				TileMode.Clamp
			)
		);
		c.drawCircle(x, y, r, paint);
	}
}

function drawLanding(c: SkCanvas, aa: number) {
	"worklet";
	for (let i = 0; i < SPARKS.n; i++) {
		const at = AUTH.seated + i * SPARKS.each;
		const p = seg(aa, at, at + SPARKS.ms);
		if (p <= 0 || p >= 1) {
			continue;
		}
		const angle = -Math.PI / 2 + (i - (SPARKS.n - 1) / 2) * 0.26;
		const far = 14 + 100 * ease(p);
		spark(
			c,
			SEAT_PT.x + Math.cos(angle) * far,
			SEAT_PT.y - 4 + Math.sin(angle) * far * 1.3,
			1.5 + (i % 3),
			1 - p
		);
	}
}

/** Above the sign-in buttons, because the coal comes out of one. */
export function CoalCanvas({
	eng,
	stage,
}: {
	eng: SharedValue<SEng>;
	stage: Stage;
}) {
	const kick = useCanvasKick();
	const { dx, dy, W, H } = stage;
	const picture = useDerivedValue(() => {
		const e = eng.get();
		const aa = ageAuth(e);
		if (e.rm || aa < AUTH.back || aa > AUTH.seated + SPARKS.ms * 2) {
			return emptyPicture();
		}
		const rec = Skia.PictureRecorder();
		const c = rec.beginRecording(Skia.XYWHRect(0, 0, W, H));
		c.translate(dx, dy);
		if (aa < AUTH.seated + 50) {
			drawCoal(c, aa, e.coalY);
		}
		drawLanding(c, aa);
		return rec.finishRecordingAsPicture();
	});
	return (
		<Canvas pointerEvents="none" style={StyleSheet.absoluteFill}>
			<Picture key={kick} picture={picture} />
		</Canvas>
	);
}
