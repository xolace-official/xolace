import { useEffect, useState } from "react";
import { View } from "react-native";
import Animated, { FadeOut } from "react-native-reanimated";
import { AppText } from "@/components/shared/app-text";
import { riseIn } from "@/design/entering";
import { PLAY_AS_CHOSEN } from "@/design/springs";
import { INTAKE_COPY } from "@/features/intake/v2/copy";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";

const IN_DELAY_MS = 240;
const OUT_MS = 140;
const LATE_MS = 3600;

/** Under the shuffling deck while the answer is read. */
export function SortingWords({ top }: { top: number }) {
	const reduced = useEffectiveReducedMotion();
	const [late, setLate] = useState(false);
	// biome-ignore lint/plugin/no-unreasoned-effect: a timer that changes the line once the wait runs long.
	useEffect(() => {
		const timer = setTimeout(() => setLate(true), LATE_MS);
		return () => clearTimeout(timer);
	}, []);
	return (
		<Animated.View
			className="absolute inset-x-6"
			entering={riseIn(IN_DELAY_MS, reduced)}
			exiting={FadeOut.duration(OUT_MS).reduceMotion(
				PLAY_AS_CHOSEN.reduceMotion
			)}
			pointerEvents="none"
			style={{ top }}
		>
			<View accessibilityLiveRegion="polite" accessible>
				<AppText center variant="headlineL">
					{INTAKE_COPY.sorting.title}
				</AppText>
				<AppText center className="mt-1.5" color="muted" variant="subhead">
					{late ? INTAKE_COPY.sorting.late : INTAKE_COPY.sorting.now}
				</AppText>
			</View>
		</Animated.View>
	);
}
