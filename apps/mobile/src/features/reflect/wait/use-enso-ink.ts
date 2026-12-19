import { useEffect } from "react";
import {
	cancelAnimation,
	Easing,
	ReduceMotion,
	useFrameCallback,
	useSharedValue,
	withDelay,
	withTiming,
} from "react-native-reanimated";
import type { FaceHandle } from "@/components/xolace-face/use-face";
import { PLAY_AS_CHOSEN } from "@/design/springs";
import { ENSO } from "../motion";

export type EnsoMode = "paint" | "offline" | "closed";

const DEG = Math.PI / 180;
const MS = 1000;
const FRAME_MS = 16;
const MAX_STEP_MS = 50;
const BLOT_FROM = 0.2;
const CLOSE_EASE = Easing.bezier(0.2, 0.8, 0.2, 1);
const BLEED_EASE = Easing.out(Easing.cubic);
const OFFLINE = { ms: 1000, reach: 0.06 } as const;

interface Options {
	bleedOnce?: { delayMs: number; ms: number };
	face: FaceHandle;
	follow: boolean;
	full: number;
	landed: boolean;
	length: number;
	low: boolean;
	mode: EnsoMode;
	reduced: boolean;
	running: boolean;
}

const bleedIn = (delayMs: number, ms: number) =>
	withDelay(
		delayMs,
		withTiming(1, { duration: ms, easing: BLEED_EASE, ...PLAY_AS_CHOSEN }),
		ReduceMotion.Never
	);

export function useEnsoInk({
	mode,
	landed,
	running,
	reduced,
	low,
	face,
	follow,
	bleedOnce,
	length,
	full,
}: Options) {
	const closed = mode === "closed";
	const head = useSharedValue(closed ? full : 0);
	const bleed = useSharedValue(0);
	const blot = useSharedValue(closed ? 1 : BLOT_FROM);
	const dry = useSharedValue(0);
	const elapsed = useSharedValue(0);

	const painting = mode === "paint" && !landed;
	const frame = useFrameCallback((f) => {
		const dt = Math.min(f.timeSincePreviousFrame ?? FRAME_MS, MAX_STEP_MS) / MS;
		elapsed.set(elapsed.get() + dt);
		const p = ENSO.cap * (1 - Math.exp(-elapsed.get() / ENSO.tau));
		head.set(p * length);
		if (follow) {
			const a = (ENSO.startDeg + p * ENSO.sweepDeg) * DEG;
			face.lookNow(Math.cos(a), Math.sin(a));
		}
	}, false);
	const { setActive } = frame;
	// biome-ignore lint/plugin/no-unreasoned-effect: runs the enso's ink (a Reanimated frame callback) while it paints.
	useEffect(() => {
		setActive(painting && running && !reduced);
		return () => setActive(false);
	}, [painting, running, reduced, setActive]);

	// biome-ignore lint/plugin/no-unreasoned-effect: sets the enso's head (a Reanimated shared value) without motion when motion is reduced.
	useEffect(() => {
		if (painting && reduced) {
			head.set(ENSO.cap * length);
		}
	}, [painting, reduced, head, length]);

	// biome-ignore lint/plugin/no-unreasoned-effect: blots and dries the ink (Reanimated shared values).
	useEffect(() => {
		if (closed) {
			return;
		}
		if (reduced) {
			blot.set(1);
			dry.set(ENSO.dryOpacity);
			return;
		}
		blot.set(
			withTiming(1, {
				duration: ENSO.blotMs,
				easing: CLOSE_EASE,
				...PLAY_AS_CHOSEN,
			})
		);
		dry.set(
			withDelay(
				ENSO.dryDelayMs,
				withTiming(ENSO.dryOpacity, {
					duration: ENSO.dryMs,
					...PLAY_AS_CHOSEN,
				}),
				ReduceMotion.Never
			)
		);
	}, [closed, reduced, blot, dry]);

	// biome-ignore lint/plugin/no-unreasoned-effect: draws the enso's head (a Reanimated shared value) partway when offline.
	useEffect(() => {
		if (mode !== "offline" || landed) {
			return;
		}
		const reach = OFFLINE.reach * length;
		head.set(
			reduced
				? reach
				: withTiming(reach, {
						duration: OFFLINE.ms,
						easing: Easing.out(Easing.quad),
						...PLAY_AS_CHOSEN,
					})
		);
	}, [mode, landed, reduced, head, length]);

	// biome-ignore lint/plugin/no-unreasoned-effect: closes the enso (Reanimated shared values) and centres the Xolace face's gaze (its engine) once the mirror lands.
	useEffect(() => {
		if (!landed || closed) {
			return;
		}
		cancelAnimation(head);
		if (follow) {
			face.look(0, 0);
		}
		if (reduced) {
			head.set(full);
			bleed.set(low ? 0 : 1);
			return;
		}
		head.set(
			withTiming(full, {
				duration: ENSO.closeMs,
				easing: CLOSE_EASE,
				...PLAY_AS_CHOSEN,
			})
		);
		if (!low) {
			bleed.set(bleedIn(ENSO.bleedDelayMs, ENSO.bleedMs));
		}
	}, [landed, closed, reduced, head, bleed, full, low, face, follow]);

	const bleedDelay = bleedOnce?.delayMs ?? -1;
	const bleedMs = bleedOnce?.ms ?? 0;
	// biome-ignore lint/plugin/no-unreasoned-effect: bleeds the ink (a Reanimated shared value).
	useEffect(() => {
		if (bleedDelay < 0 || low) {
			return;
		}
		bleed.set(reduced ? 1 : bleedIn(bleedDelay, bleedMs));
	}, [bleedDelay, bleedMs, low, reduced, bleed]);

	return { bleed, blot, dry, head };
}
