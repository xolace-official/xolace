import { Skia, type SkPicture } from "@shopify/react-native-skia";
import { useEffect, useState } from "react";
import { useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { stageFor } from "./first-run-layout";
import type { Stage } from "./first-run-motion";

export function useStage(): Stage {
	const { width, height } = useWindowDimensions();
	return stageFor(width, height, useSafeAreaInsets());
}

/** A picture with one all but clear pixel: a canvas given nothing to draw can stay unmounted. */
export function emptyPicture(): SkPicture {
	"worklet";
	const rec = Skia.PictureRecorder();
	const paint = Skia.Paint();
	paint.setColor(Skia.Color("rgba(0,0,0,0.004)"));
	rec
		.beginRecording(Skia.XYWHRect(0, 0, 1, 1))
		.drawRect(Skia.XYWHRect(0, 0, 1, 1), paint);
	return rec.finishRecordingAsPicture();
}

const KICKS_MS = [16, 300, 1000] as const;
export function useCanvasKick() {
	const [gen, setGen] = useState(0);
	// biome-ignore lint/plugin/no-unreasoned-effect: timers that redraw the canvas at its kick times after mount.
	useEffect(() => {
		const ids = KICKS_MS.map((ms, i) => setTimeout(() => setGen(i + 1), ms));
		return () => {
			for (const id of ids) {
				clearTimeout(id);
			}
		};
	}, []);
	return gen;
}
