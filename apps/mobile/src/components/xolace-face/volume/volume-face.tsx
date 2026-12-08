// Flux with volume: a companion body drawn on the UI thread from a volume built once, posed by
// the face kit (useFace) plus its own resting motion and Talk's states. One clock for every face;
// a face off screen or under reduced motion records no frames until its pose changes.
import { Canvas, createPicture, Picture } from "@shopify/react-native-skia";
import { useIsFocused } from "expo-router/react-navigation";
import { useEffect, useState } from "react";
import { View } from "react-native";
import {
	ReduceMotion,
	type SharedValue,
	useDerivedValue,
	useSharedValue,
	withTiming,
} from "react-native-reanimated";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { useTokenColors } from "@/lib/use-token-color";
import type { EyeStyle } from "../face-geo";
import type { PaletteName } from "../face-palette";
import { NEUTRAL } from "../pose";
import type { FaceHandle } from "../use-face";
import { type Act, actIndex } from "./acts";
import { faceClock, stillClock, useHoldClock } from "./clock";
import { type BodyName, hasBeak, paletteOf } from "./companions";
import { paintVolume } from "./paint-volume";
import { prepareVolume } from "./prepare";
import { keptAt } from "./stack-slices";
import { lookOf, pathsOf } from "./ui-skia";
import { lookSpec } from "./volume-look";
import { volumePose } from "./volume-pose";

type Props = {
	body?: BodyName;
	face: FaceHandle;
	size: number;
	/** Eyes only (everywhere) or the full face (the mood check-in). */
	full?: boolean;
	eyes?: EyeStyle;
	palette?: PaletteName;
	act?: Act;
	/** Holds one still frame (a companion not picked in the carousel): no clock, no motion. */
	still?: boolean;
	/** Dev only: [frames, total ms, worst ms] recorded on the UI thread. */
	stats?: SharedValue<number[]>;
};

const ACT_MS = 450;
const SEED_RANGE = 2 ** 31;
const TOKENS = [
	"accent",
	"muted",
	"face-pupil",
	"face-sclera",
	"face-blush",
	"face-brow",
	"face-highlight",
] as const;

const now = () => {
	"worklet";
	return globalThis.performance?.now?.() ?? Date.now();
};

export function VolumeFace({
	act = "rest",
	body = "flame",
	eyes = "round",
	face,
	full = false,
	palette,
	size,
	still = false,
	stats,
}: Props) {
	const reduced = useEffectiveReducedMotion();
	const onScreen = useIsFocused();
	const moving = onScreen && !reduced && !still;
	useHoldClock(moving);
	const clock = moving ? faceClock : stillClock;
	const [seed] = useState(() => Math.floor(Math.random() * SEED_RANGE));

	const [accent, muted, ink, sclera, blush, brow, highlight] =
		useTokenColors(TOKENS);
	const spec = lookSpec(
		{
			accent,
			blush,
			brow,
			glint: sclera,
			highlight,
			ink,
			muted,
			palette: palette ?? paletteOf(body),
			sclera,
		},
		{ beak: hasBeak(body), eyes, full }
	);
	const prep = prepareVolume(body, full ? "full" : "eyes");
	const kept = { x: keptAt(prep.x, size), z: keptAt(prep.z, size) };

	const actNow = useSharedValue(actIndex(act));
	const actFrom = useSharedValue(actIndex(act));
	const actT = useSharedValue(1);
	useEffect(() => {
		const next = actIndex(act);
		if (next === actNow.get()) {
			return;
		}
		actFrom.set(actNow.get());
		actNow.set(next);
		actT.set(0);
		actT.set(
			withTiming(1, {
				duration: reduced ? 0 : ACT_MS,
				reduceMotion: ReduceMotion.Never,
			})
		);
	}, [act, actFrom, actNow, actT, reduced]);

	// A still face draws the neutral pose once: the face kit's blinks and glances would redraw it.
	const restPose = useSharedValue(NEUTRAL);
	const rest = useSharedValue(0);
	const pose = still ? restPose : face.pose;
	const hopAmount = still ? rest : face.hopAmount;
	const nodAmount = still ? rest : face.nodAmount;
	const picture = useDerivedValue(() => {
		const start = now();
		const p = pose.get();
		const vp = volumePose({
			act: actNow.get(),
			actFrom: actFrom.get(),
			actT: actT.get(),
			clock: clock.get(),
			hop: hopAmount.get(),
			nod: nodAmount.get(),
			pose: p,
			reduced: reduced || still,
			seed,
		});
		const pic = createPicture(
			(canvas) =>
				paintVolume(
					canvas,
					prep,
					pathsOf(prep),
					kept,
					vp,
					p,
					lookOf(spec),
					size
				),
			{ height: size, width: size }
		);
		if (stats) {
			const took = now() - start;
			const s = stats.get();
			stats.set([s[0] + 1, s[1] + took, Math.max(s[2], took)]);
		}
		return pic;
	});

	return (
		<View
			accessibilityElementsHidden
			importantForAccessibility="no-hide-descendants"
			style={{ height: size, width: size }}
		>
			<Canvas style={{ height: size, width: size }}>
				<Picture picture={picture} />
			</Canvas>
		</View>
	);
}
