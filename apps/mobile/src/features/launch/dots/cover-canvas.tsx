import { Canvas, Picture, Skia } from "@shopify/react-native-skia";
import { StyleSheet, useWindowDimensions } from "react-native";
import { type SharedValue, useDerivedValue } from "react-native-reanimated";
import { looseDots } from "@/lib/loose-dots/loose-dots";
import { looseDrift, STILL_SCALE } from "@/lib/loose-dots/loose-drift";
import type { LaunchLanding, LaunchScheme } from "../launch-model";
import { drawCover } from "./draw-cover";
import { GROUND } from "./launch-palette";

/** The dots over the still picture: the same ones in the same places, free to move. */
export function CoverCanvas({
	ending,
	left,
	scheme,
}: {
	ending: LaunchLanding | null;
	/** Seconds since the cover started to leave: 0 until then. */
	left: SharedValue<number>;
	scheme: LaunchScheme;
}) {
	const { height, width } = useWindowDimensions();
	const dots = looseDots(scheme);
	const ground = GROUND[scheme];
	const picture = useDerivedValue(() => {
		const rec = Skia.PictureRecorder();
		drawCover(rec.beginRecording(Skia.XYWHRect(0, 0, width, height)), {
			dots,
			drift: looseDrift.get(),
			ending,
			ground,
			height,
			left: left.get(),
			rest: STILL_SCALE,
			width,
		});
		return rec.finishRecordingAsPicture();
	});
	return (
		<Canvas pointerEvents="none" style={StyleSheet.absoluteFill}>
			<Picture picture={picture} />
		</Canvas>
	);
}
