import { useEffect } from "react";
import Animated, {
	useAnimatedStyle,
	useSharedValue,
	withRepeat,
	withTiming,
} from "react-native-reanimated";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";

const PULSE_MS = 1600;
const LOW = 0.35;
const SWING = 0.4;

/** Where the waveform will be, breathing while the piece is made; still under reduced motion. */
export function MakingShimmer({ height }: { height: number }) {
	const reduced = useEffectiveReducedMotion();
	const x = useSharedValue(0);
	// biome-ignore lint/plugin/no-unreasoned-effect: runs the making shimmer (a Reanimated shared value).
	useEffect(() => {
		if (!reduced) {
			x.set(withRepeat(withTiming(1, { duration: PULSE_MS }), -1, true));
		}
	}, [reduced, x]);
	const style = useAnimatedStyle(() => ({ opacity: LOW + SWING * x.get() }));
	return (
		<Animated.View
			className="flex-1 rounded-full bg-surface-secondary"
			style={[{ height }, style]}
		/>
	);
}
