// PROTOTYPE (proto/flux-volume): an open-bot-avatar body drawn with Skia.
// v1 runs the engine on the JS thread each frame and hands Skia a picture.
import { Canvas, createPicture, Picture } from "@shopify/react-native-skia";
import { type RefObject, useEffect, useRef } from "react";
import { useSharedValue } from "react-native-reanimated";
import { lerpPose, type Pose } from "../pose";
import { beakFor } from "./beak";
import { createAnimator } from "./engine/animator.ts";
import { liveFrame } from "./engine/render.ts";
import type { AvatarDefinition, AvatarMood } from "./engine/types.ts";
import type { FaceFrame } from "./face-on-frame";
import { type Look, paintFrame } from "./paint-frame";
import {
	facePoseFor,
	type ProtoState,
	speakingBeat,
	stateOf,
} from "./talk-states";

export type VolumeStats = {
	/** Frames painted per second. */
	fps: number;
	/** Average JS time per frame: engine plus recording the picture, ms. */
	frameMs: number;
	/** Worst JS time per frame in the window, ms. */
	worstMs: number;
	/** The first frame, which builds the volume, ms. */
	buildMs: number;
};

export type Gaze = { x: number; y: number } | null;

type Props = {
	definition: AvatarDefinition;
	size: number;
	state: ProtoState;
	mood: AvatarMood;
	depth: number;
	look: Omit<Look, "face" | "beak">;
	/** Draw Flux's full face (the face kit's) instead of the engine's eyes. */
	face?: Omit<FaceFrame, "pose"> | null;
	reduced: boolean;
	target?: RefObject<Gaze>;
	onStats?: (stats: VolumeStats) => void;
};

const STATS_EVERY = 30;
/** How fast the face eases to a new state's pose, per second. */
const FACE_EASE = 7;
const SPEAKING_MOUTH = 1;
const MS = 1000;
const EMPTY = createPicture(() => undefined);

export function FluxVolume(props: Props) {
	const { definition, depth, size } = props;
	const picture = useSharedValue(EMPTY);
	const latest = useRef(props);
	useEffect(() => {
		latest.current = props;
	});

	useEffect(() => {
		const animator = createAnimator();
		const beak = beakFor(definition);
		const start = performance.now();
		let raf = 0;
		let buildMs = -1;
		let frames = 0;
		let spent = 0;
		let worst = 0;
		let windowStart = start;
		let face: Pose | null = null;
		let last = start;

		const tick = () => {
			const o = latest.current;
			const now = performance.now();
			const step = animator.step({
				mood: o.mood,
				now,
				reducedMotion: o.reduced,
				state: stateOf(o.state),
				target: o.target?.current ?? null,
			});
			const frame = liveFrame(definition, {
				color: o.look.body[0],
				depth,
				gaze: step.gaze,
				mood: o.mood,
				motionBlend: step.motionBlend,
				reducedMotion: o.reduced,
				size,
				state: stateOf(o.state),
				stateAge: step.stateAge,
				time: (now - start) / MS,
			});
			const goal = facePoseFor(o.state, o.mood);
			const ease = 1 - Math.exp((-FACE_EASE * (now - last)) / MS);
			face = face ? lerpPose(face, goal, o.reduced ? 1 : ease) : goal;
			last = now;
			const talking = o.state === "speaking" && !o.reduced;
			const pose = talking
				? {
						...face,
						mouthOpen: SPEAKING_MOUTH * speakingBeat((now - start) / MS),
					}
				: face;
			const look: Look = {
				...o.look,
				beak,
				face: o.face ? { ...o.face, pose } : null,
			};
			picture.set(
				createPicture((canvas) => paintFrame(canvas, frame, size, look), {
					height: size,
					width: size,
				})
			);
			const took = performance.now() - now;
			if (buildMs < 0) {
				buildMs = took;
			} else {
				frames++;
				spent += took;
				worst = Math.max(worst, took);
			}
			if (frames >= STATS_EVERY) {
				const end = performance.now();
				o.onStats?.({
					buildMs,
					fps: (frames * MS) / (end - windowStart),
					frameMs: spent / frames,
					worstMs: worst,
				});
				frames = 0;
				spent = 0;
				worst = 0;
				windowStart = end;
			}
			raf = requestAnimationFrame(tick);
		};
		raf = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(raf);
	}, [definition, depth, size, picture]);

	return (
		<Canvas style={{ height: size, width: size }}>
			<Picture picture={picture} />
		</Canvas>
	);
}
