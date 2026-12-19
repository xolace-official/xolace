import {
	ImageFormat,
	PaintStyle,
	Skia,
	StrokeCap,
} from "@shopify/react-native-skia";

/**
 * The Make tab's plus with the unseen-pieces dot inside it (#1005). On iOS 26
 * Make is a glass button apart from the bar, and the system badge on its
 * corner is cut off where it leaves the button; here the dot sits inside
 * the icon's own square, so nothing is clipped.
 *
 * Measured from iOS 26.5's own `plus` in the glass button: 18.7 pt across,
 * a 2.4 pt round-capped stroke, centred.
 */
const BOX = 28;
const SCALE = 3;
const PLUS = 18.7;
const STROKE = 2.4;
const DOT_R = 3.5;
/** The dot's centre, in the box's top-right corner, clear of the plus. */
const DOT_X = 23.5;
const DOT_Y = 4.5;
const PNG_QUALITY = 100;

interface TabIconSource {
	height: number;
	scale: number;
	uri: string;
	width: number;
}

/** A plus in `ink` with a `dot`-coloured dot, as a tab icon image; null if Skia can't draw. */
export function plusWithDot(ink: string, dot: string): TabIconSource | null {
	const px = BOX * SCALE;
	const surface = Skia.Surface.MakeOffscreen(px, px);
	if (!surface) {
		return null;
	}
	const canvas = surface.getCanvas();
	const mid = px / 2;
	const arm = ((PLUS - STROKE) / 2) * SCALE;

	const stroke = Skia.Paint();
	stroke.setAntiAlias(true);
	stroke.setStyle(PaintStyle.Stroke);
	stroke.setStrokeWidth(STROKE * SCALE);
	stroke.setStrokeCap(StrokeCap.Round);
	stroke.setColor(Skia.Color(ink));
	// One path, so the translucent ink isn't laid twice where the arms cross.
	const plus = Skia.PathBuilder.Make()
		.moveTo(mid - arm, mid)
		.lineTo(mid + arm, mid)
		.moveTo(mid, mid - arm)
		.lineTo(mid, mid + arm)
		.detach();
	canvas.drawPath(plus, stroke);

	const fill = Skia.Paint();
	fill.setAntiAlias(true);
	fill.setColor(Skia.Color(dot));
	canvas.drawCircle(DOT_X * SCALE, DOT_Y * SCALE, DOT_R * SCALE, fill);

	surface.flush();
	const image = surface.makeImageSnapshot();
	const png = image.encodeToBase64(ImageFormat.PNG, PNG_QUALITY);
	image.dispose();
	surface.dispose();
	return {
		height: BOX,
		scale: SCALE,
		uri: `data:image/png;base64,${png}`,
		width: BOX,
	};
}
