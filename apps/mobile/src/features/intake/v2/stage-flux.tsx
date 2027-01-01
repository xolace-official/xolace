import { View } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { MoodFlux } from "@/components/xolace-face/mood-flux";
import type { Mood } from "@/components/xolace-face/pose";
import { spring } from "@/design/springs";
import { FLUX_BASE, type Spot } from "@/features/intake/v2/cards/layout";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";

interface Props {
	mood: Mood;
	shown: boolean;
	spot: Spot;
}

/** One Flux for the whole intake, drawn once at full size and moved to where each step has them. */
export function StageFlux({ mood, shown, spot }: Props) {
	const reduced = useEffectiveReducedMotion();
	const scale = spot.size / FLUX_BASE;
	const y = spot.top - (FLUX_BASE - spot.size) / 2;
	const style = useAnimatedStyle(() => ({
		opacity: spring("glide", shown ? 1 : 0, reduced),
		transform: [
			{ translateY: spring("glide", y, reduced) },
			{ scale: spring("glide", scale, reduced) },
		],
	}));
	return (
		<View
			className="absolute inset-x-0 top-0 items-center"
			pointerEvents="none"
		>
			<Animated.View style={style}>
				<MoodFlux mood={mood} plain size={FLUX_BASE} />
			</Animated.View>
		</View>
	);
}
