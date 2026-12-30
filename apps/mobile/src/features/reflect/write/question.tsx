import { useRef, useState } from "react";
import { View, type ViewInstance } from "react-native";
import Animated from "react-native-reanimated";
import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { fadeUp } from "@/design/entering";
import { playSoftPress } from "@/lib/haptics";
import { COPY } from "../copy";
import { SWAP } from "../motion";
import { useReflect } from "../reflect-data";
import { useReflectDraw } from "../reflect-draw";
import { useSayQuestion } from "./use-say-question";

const QUESTION = {
	fontSize: 26,
	letterSpacing: -0.65,
	lineHeight: 29,
} as const;
/**
 * A stray tap swaps the question for good, so this covers only the foot of its last
 * line, and stops short of the field. 31 pt tall, or 44 with picked words below.
 */
const REACH = { bottom: 1, left: 12, right: 12, top: 12 } as const;
const REACH_OVER_PICKS = { ...REACH, bottom: 14 } as const;

/** What Reflect opened with and, under a question, the quiet way to another. */
export function Question({ askElse }: { askElse: boolean }) {
	const { state, actions } = useReflect();
	const { reduced } = useReflectDraw();
	const [swaps, setSwaps] = useState(0);
	const heading = useRef<ViewInstance | null>(null);
	useSayQuestion({
		heading,
		last: !state.canAskElse,
		prompt: state.prompt,
		swaps,
	});

	return (
		<View className="flex-1 gap-0.5">
			{/* Stands still around the fade: a screen reader can't move to what isn't seen yet. */}
			<View
				accessibilityLabel={state.prompt}
				accessibilityRole="header"
				accessible
				ref={heading}
			>
				<Animated.View
					entering={
						swaps > 0 ? fadeUp(0, SWAP.ms, SWAP.rise, reduced) : undefined
					}
					key={swaps}
				>
					<AppText style={QUESTION} variant="title">
						{state.prompt}
					</AppText>
				</Animated.View>
			</View>
			{askElse ? (
				<PressScale
					className="self-start"
					haptic={playSoftPress}
					hitSlop={state.picks.length > 0 ? REACH_OVER_PICKS : REACH}
					onPress={() => {
						setSwaps((n) => n + 1);
						actions.askSomethingElse();
					}}
				>
					<AppText color="muted" variant="detail">
						{COPY.write.askElse}
					</AppText>
				</PressScale>
			) : null}
		</View>
	);
}
