import { useState } from "react";
import { View } from "react-native";
import Animated from "react-native-reanimated";
import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { fadeUp } from "@/design/entering";
import { playSoftPress } from "@/lib/haptics";
import { COPY } from "../copy";
import { SWAP } from "../motion";
import { useReflect } from "../reflect-data";
import { useReflectDraw } from "../reflect-draw";

const QUESTION = {
	fontSize: 26,
	letterSpacing: -0.65,
	lineHeight: 29,
} as const;
/** 44 pt tall for a finger, mostly over the question: the field below takes its own taps. */
const REACH = { bottom: 1, left: 12, right: 12, top: 25 } as const;

/** What Reflect opened with and, under a question, the quiet way to another. */
export function Question() {
	const { state, actions } = useReflect();
	const { reduced } = useReflectDraw();
	const [swaps, setSwaps] = useState(0);

	return (
		<View className="flex-1 gap-0.5">
			<Animated.View
				entering={
					swaps > 0 ? fadeUp(0, SWAP.ms, SWAP.rise, reduced) : undefined
				}
				key={swaps}
			>
				<AppText accessibilityRole="header" style={QUESTION} variant="title">
					{state.prompt}
				</AppText>
			</Animated.View>
			{state.canAskElse ? (
				<PressScale
					className="self-start"
					haptic={playSoftPress}
					hitSlop={REACH}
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
