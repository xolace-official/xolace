import { useEffect } from "react";
import Animated, {
	Easing,
	useAnimatedStyle,
	useSharedValue,
	withDelay,
	withSequence,
	withTiming,
} from "react-native-reanimated";
import { useFace } from "@/components/xolace-face/use-face";
import { XolaceFace } from "@/components/xolace-face/xolace-face";
import { PLAY_AS_CHOSEN } from "@/design/springs";
import { useWelcomeBack } from "../welcome-back-data";
import { FACE_GEO, FACE_TIMING, GREET_FACE } from "./return-face";
import { useTickPose } from "./use-tick-pose";

const RISE_EASE = Easing.bezier(0.25, 1, 0.4, 1);
const PAGE_EASE = Easing.bezier(0.2, 0.85, 0.25, 1);

export function GreetingFace({ running }: { running: boolean }) {
	const { state } = useWelcomeBack();
	const { mode, enter, page, tickKey, reduced } = state;
	const left = mode === "left";
	const acute = state.items.card?.tier === "acute";
	let rest = GREET_FACE.watch;
	if (left) {
		rest = GREET_FACE.calm;
	} else if (acute) {
		rest = GREET_FACE.soft;
	}
	const arriving = enter && !left && !acute;
	const face = useFace(arriving ? GREET_FACE.heard : rest, running);
	const geo = left ? FACE_GEO.left : FACE_GEO.greet;
	const { rise, sink, fade } = FACE_GEO;

	const y = useSharedValue(enter && !reduced ? rise.from : 0);
	const opacity = useSharedValue(enter && reduced ? 0 : 1);
	const sunk = useSharedValue(page === "prompt" ? sink.by : 0);

	// biome-ignore lint/plugin/no-unreasoned-effect: rises the face in (Reanimated shared values).
	useEffect(() => {
		if (!enter) {
			return;
		}
		if (reduced) {
			opacity.set(
				withDelay(
					fade.delay,
					withTiming(1, { duration: fade.ms, ...PLAY_AS_CHOSEN })
				)
			);
			return;
		}
		const up = rise.ms * rise.at;
		const ease = { easing: RISE_EASE, ...PLAY_AS_CHOSEN };
		y.set(
			withDelay(
				rise.delay,
				acute
					? withTiming(0, { duration: rise.ms, ...ease })
					: withSequence(
							withTiming(-rise.over, { duration: up, ...ease }),
							withTiming(0, { duration: rise.ms - up, ...ease })
						)
			)
		);
	}, [enter, reduced, acute, y, opacity]);

	const { to, nod } = face;
	// biome-ignore lint/plugin/no-unreasoned-effect: a timer that rests the Xolace face (its engine) after it arrives.
	useEffect(() => {
		if (!arriving) {
			return;
		}
		const id = setTimeout(() => to(rest), FACE_TIMING.restAfterMs);
		return () => clearTimeout(id);
	}, [arriving, rest, to]);

	useTickPose({
		glad: () => {
			to(acute ? GREET_FACE.soft : GREET_FACE.glad);
			nod();
		},
		gladMs: FACE_TIMING.gladMs,
		rest: () => to(rest),
		tickKey,
	});

	// biome-ignore lint/plugin/no-unreasoned-effect: sinks the face for the prompt page (a Reanimated shared value).
	useEffect(() => {
		const by = page === "prompt" ? sink.by : 0;
		sunk.set(
			reduced
				? by
				: withTiming(by, {
						duration: sink.ms,
						easing: PAGE_EASE,
						...PLAY_AS_CHOSEN,
					})
		);
	}, [page, reduced, sunk]);

	const style = useAnimatedStyle(() => ({
		opacity: opacity.get(),
		transform: [{ translateY: y.get() + sunk.get() }],
	}));

	return (
		<Animated.View
			accessibilityElementsHidden
			className="absolute z-0 self-center"
			importantForAccessibility="no-hide-descendants"
			pointerEvents="none"
			style={[{ height: geo.size, top: -geo.top, width: geo.size }, style]}
		>
			<XolaceFace face={face} size={geo.size} />
		</Animated.View>
	);
}
