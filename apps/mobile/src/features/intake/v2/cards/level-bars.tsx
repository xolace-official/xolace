import { View } from "react-native";
import Animated, {
	type SharedValue,
	useAnimatedStyle,
	withTiming,
} from "react-native-reanimated";
import { PLAY_AS_CHOSEN } from "@/design/springs";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { useVoiceLevels, VOICE_LEVELS } from "@/lib/speech/use-voice-levels";

const HEIGHT = 40;
const REST = 0.16;
const STEP_MS = 110;
/** How loud the bars look when motion is reduced and they stay still. */
const STILL = 0.5;
/** From the newest level in the middle out to the oldest at each end. */
const BARS = Array.from(
	{ length: VOICE_LEVELS * 2 - 1 },
	(_, i) => i - VOICE_LEVELS + 1
);

/** How loud the voice is, rippling out from the middle as they talk. */
export function LevelBars() {
	const levels = useVoiceLevels();
	const reduced = useEffectiveReducedMotion();
	return (
		<View
			accessibilityElementsHidden
			className="flex-row items-center justify-between px-[18px]"
			importantForAccessibility="no-hide-descendants"
			style={{ height: HEIGHT }}
		>
			{BARS.map((from) => (
				<Bar
					age={Math.abs(from)}
					key={from}
					levels={levels}
					reduced={reduced}
				/>
			))}
		</View>
	);
}

function Bar({
	age,
	levels,
	reduced,
}: {
	age: number;
	levels: SharedValue<readonly number[]>;
	reduced: boolean;
}) {
	const fade = 1 - age / (VOICE_LEVELS * 1.25);
	const style = useAnimatedStyle(() => {
		const level = reduced ? STILL : (levels.get()[age] ?? 0);
		const scaleY = REST + (1 - REST) * fade * level;
		return {
			transform: [
				{
					scaleY: reduced
						? scaleY
						: withTiming(scaleY, { duration: STEP_MS, ...PLAY_AS_CHOSEN }),
				},
			],
		};
	});
	return (
		<Animated.View
			className="w-[3px] rounded-full bg-intake-ink"
			style={[{ height: HEIGHT }, style]}
		/>
	);
}
