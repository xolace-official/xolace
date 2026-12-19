import { type ReactNode, useEffect } from "react";
import type { StyleProp, ViewStyle } from "react-native";
import Animated, {
	Easing,
	useAnimatedStyle,
	useSharedValue,
	withTiming,
} from "react-native-reanimated";
import { PLAY_AS_CHOSEN, REDUCED_FADE_MS } from "@/design/springs";

/** How long the care sheet takes to come and go, in ms. */
export const SHEET_MS = 320;
const ROLL = Easing.bezier(0.23, 1, 0.32, 1);

/** The sheet and its scrim fading (and the sheet rising) in and out. */
export function SheetFade({
	on,
	reduced,
	rise = 0,
	style,
	className,
	children,
}: {
	on: boolean;
	reduced: boolean;
	rise?: number;
	style?: StyleProp<ViewStyle>;
	className: string;
	children: ReactNode;
}) {
	const shown = useSharedValue(on ? 1 : 0);
	// biome-ignore lint/plugin/no-unreasoned-effect: fades the sheet (a Reanimated shared value) in and out.
	useEffect(() => {
		shown.set(
			withTiming(on ? 1 : 0, {
				duration: reduced ? REDUCED_FADE_MS : SHEET_MS,
				easing: ROLL,
				...PLAY_AS_CHOSEN,
			})
		);
	}, [on, reduced, shown]);
	const lift = reduced ? 0 : rise;
	const animated = useAnimatedStyle(() => ({
		opacity: shown.get(),
		transform: [{ translateY: (1 - shown.get()) * lift }],
	}));
	return (
		<Animated.View
			accessibilityElementsHidden={!on}
			className={className}
			importantForAccessibility={on ? "auto" : "no-hide-descendants"}
			pointerEvents={on ? "box-none" : "none"}
			style={[style, animated]}
		>
			{children}
		</Animated.View>
	);
}
