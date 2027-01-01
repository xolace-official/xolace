import { View } from "react-native";
import Animated, {
	type SharedValue,
	useAnimatedStyle,
	withTiming,
} from "react-native-reanimated";
import { PLAY_AS_CHOSEN } from "@/design/springs";
import { useVoiceLevels, VOICE_LEVELS } from "@/lib/speech/use-voice-levels";

const HEIGHT = 40;
const REST = 0.16;
const STEP_MS = 110;
/** From the newest level in the middle out to the oldest at each end. */
const BARS = Array.from(
	{ length: VOICE_LEVELS * 2 - 1 },
	(_, i) => i - VOICE_LEVELS + 1
);

/** How loud the voice is, rippling out from the middle as they talk. */
export function LevelBars() {
	const levels = useVoiceLevels();
	return (
		<View
			accessibilityElementsHidden
			className="flex-row items-center justify-between px-[18px]"
			importantForAccessibility="no-hide-descendants"
			style={{ height: HEIGHT }}
		>
			{BARS.map((from) => (
				<Bar age={Math.abs(from)} key={from} levels={levels} />
			))}
		</View>
	);
}

function Bar({
	age,
	levels,
}: {
	age: number;
	levels: SharedValue<readonly number[]>;
}) {
	const fade = 1 - age / (VOICE_LEVELS * 1.25);
	const style = useAnimatedStyle(() => ({
		transform: [
			{
				scaleY: withTiming(
					REST + (1 - REST) * fade * (levels.get()[age] ?? 0),
					{
						duration: STEP_MS,
						...PLAY_AS_CHOSEN,
					}
				),
			},
		],
	}));
	return (
		<Animated.View
			className="w-[3px] rounded-full bg-intake-ink"
			style={[{ height: HEIGHT }, style]}
		/>
	);
}
