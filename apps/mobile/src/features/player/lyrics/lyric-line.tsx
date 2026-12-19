import { type ReactNode, useEffect } from "react";
import Animated, {
	useAnimatedStyle,
	useSharedValue,
	withTiming,
} from "react-native-reanimated";
import { PLAY_AS_CHOSEN } from "@/design/springs";

/** The row sung now, the rows beside it, and the rest. */
const FOCUS = [1, 0.42] as const;
const REST = 0.2;
const FADE = { duration: 300, ...PLAY_AS_CHOSEN };

const focusOpacity = (distance: number) => FOCUS[distance] ?? REST;

/** One lyric row, faded by how far it is from the one sung now; reduced, it changes at once. */
export function LyricLine({
	distance,
	reduced,
	children,
}: {
	distance: number;
	reduced: boolean;
	children: ReactNode;
}) {
	const opacity = useSharedValue(focusOpacity(distance));
	// biome-ignore lint/plugin/no-unreasoned-effect: fades the line (a Reanimated shared value) by its distance from the one sung.
	useEffect(() => {
		const to = focusOpacity(distance);
		opacity.set(reduced ? to : withTiming(to, FADE));
	}, [distance, reduced, opacity]);
	const style = useAnimatedStyle(() => ({ opacity: opacity.get() }));
	return <Animated.View style={style}>{children}</Animated.View>;
}
