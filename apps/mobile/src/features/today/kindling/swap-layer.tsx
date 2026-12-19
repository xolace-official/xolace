import { type ReactNode, useEffect, useEffectEvent } from "react";
import Animated, {
	Easing,
	useAnimatedStyle,
	useSharedValue,
	withDelay,
	withTiming,
} from "react-native-reanimated";
import { EASE_OUT, PLAY_AS_CHOSEN, REDUCED_FADE_MS } from "@/design/springs";

export const SWAP = { inAt: 80, inMs: 320, outMs: 220 } as const;
const EASE_IN = Easing.bezier(0.4, 0, 1, 1);

interface Props {
	children: ReactNode;
	fadeIn: boolean;
	out: { left: number; right: number; top: number } | null;
	reduced: boolean;
}

export function SwapLayer({ out, fadeIn, reduced, children }: Props) {
	const opacity = useSharedValue(fadeIn ? 0 : 1);
	const leaving = out !== null;
	const fade = useEffectEvent((fadeOut: boolean) => {
		if (fadeOut) {
			opacity.set(
				withTiming(0, {
					duration: reduced ? REDUCED_FADE_MS : SWAP.outMs,
					easing: EASE_IN,
					...PLAY_AS_CHOSEN,
				})
			);
			return;
		}
		if (opacity.get() === 1) {
			return;
		}
		const rise = withTiming(1, {
			duration: reduced ? REDUCED_FADE_MS : SWAP.inMs,
			easing: EASE_OUT,
			...PLAY_AS_CHOSEN,
		});
		opacity.set(reduced ? rise : withDelay(SWAP.inAt, rise));
	});
	// biome-ignore lint/plugin/no-unreasoned-effect: fades the leaving card (a Reanimated shared value).
	useEffect(() => {
		fade(leaving);
	}, [leaving]);
	const style = useAnimatedStyle(() => ({ opacity: opacity.get() }));

	return (
		<Animated.View
			accessibilityElementsHidden={leaving}
			importantForAccessibility={leaving ? "no-hide-descendants" : "auto"}
			pointerEvents={leaving ? "none" : "auto"}
			style={[out ? { position: "absolute", ...out } : null, style]}
		>
			{children}
		</Animated.View>
	);
}
