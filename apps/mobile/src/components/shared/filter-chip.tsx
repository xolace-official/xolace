import { useEffect } from "react";
import { Presets } from "react-native-pulsar";
import Animated, {
	interpolateColor,
	useAnimatedStyle,
	useSharedValue,
	withTiming,
} from "react-native-reanimated";
import { AnimatedAppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { clearOf } from "@/design/clear-of";
import { PLAY_AS_CHOSEN, REDUCED_FADE_MS } from "@/design/springs";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { useTokenColors } from "@/lib/use-token-color";

const HEIGHT = 40;
const PAD_H = 15;
const FADE_MS = 220;

/** One of a row of chips that filter what's under them: only one is on. */
export function FilterChip({
	label,
	on,
	onPress,
	testID,
}: {
	label: string;
	on: boolean;
	onPress: () => void;
	testID?: string;
}) {
	const [surface, foreground, separator, page] = useTokenColors([
		"surface",
		"foreground",
		"separator",
		"background",
	]);
	const ringOff = clearOf(separator);
	const reduced = useEffectiveReducedMotion();
	const p = useSharedValue(on ? 1 : 0);
	// biome-ignore lint/plugin/no-unreasoned-effect: fades the chip (a Reanimated shared value) on and off.
	useEffect(() => {
		p.set(
			withTiming(on ? 1 : 0, {
				duration: reduced ? REDUCED_FADE_MS : FADE_MS,
				...PLAY_AS_CHOSEN,
			})
		);
	}, [on, p, reduced]);
	const shell = useAnimatedStyle(() => ({
		backgroundColor: interpolateColor(p.get(), [0, 1], [surface, foreground]),
		borderColor: interpolateColor(p.get(), [0, 1], [separator, ringOff]),
	}));
	const text = useAnimatedStyle(() => ({
		color: interpolateColor(p.get(), [0, 1], [foreground, page]),
	}));

	return (
		<PressScale
			accessibilityLabel={label}
			accessibilityRole="button"
			accessibilityState={{ selected: on }}
			haptic={on ? undefined : Presets.System.selection}
			onPress={onPress}
			testID={testID}
		>
			<Animated.View
				className="justify-center border"
				style={[
					{
						borderRadius: HEIGHT / 2,
						height: HEIGHT,
						paddingHorizontal: PAD_H,
					},
					shell,
				]}
			>
				<AnimatedAppText style={text} variant="callout" weight="medium">
					{label}
				</AnimatedAppText>
			</Animated.View>
		</PressScale>
	);
}
