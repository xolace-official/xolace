import Animated, {
	ReduceMotion,
	withDelay,
	withSequence,
	withTiming,
} from "react-native-reanimated";
import { PLAY_AS_CHOSEN } from "@/design/springs";
import { cn } from "@/lib/cn";

const STRENGTH = 0.3;
const ON_MS = 160;
const HOLD_MS = 1400;
const OFF_MS = 600;

/** Comes up, stays long enough to be found, and goes. It only fades, with less motion too. */
function light() {
	"worklet";
	return {
		animations: {
			opacity: withSequence(
				ReduceMotion.Never,
				withTiming(STRENGTH, { duration: ON_MS, ...PLAY_AS_CHOSEN }),
				withDelay(
					HOLD_MS,
					withTiming(0, { duration: OFF_MS, ...PLAY_AS_CHOSEN }),
					ReduceMotion.Never
				)
			),
		},
		initialValues: { opacity: 0 },
	};
}

/** Over the bubble of the message they have just gone to. */
export function Light({ mine }: { mine: boolean }) {
	return (
		<Animated.View
			className={cn(
				"pointer-events-none absolute inset-0 rounded-[19px] opacity-0",
				mine ? "bg-accent-foreground" : "bg-accent"
			)}
			entering={light}
		/>
	);
}
