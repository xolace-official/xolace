import type { ReactNode } from "react";
import { usePanGesture } from "react-native-gesture-handler";
import Animated, {
	interpolate,
	type SharedValue,
	useAnimatedStyle,
	useSharedValue,
} from "react-native-reanimated";
import { AppText } from "@/components/shared/app-text";
import { spring } from "@/design/springs";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";

const MAX = 72;
/** The times trail the finger a little, as if the thread had weight. */
const DRAG = 0.8;
const STAMP = 70;
/** Only a drag to the left counts, and one that starts up or down is a scroll. */
const LEFT_ONLY: [number, number] = [-14, 1000];
const SCROLLS: [number, number] = [-10, 10];
const STAMP_FADES_IN = [10, 60];

/** Drag the thread left to see when each message was sent; let go and it slides back. */
export function useTimeReveal() {
	const reveal = useSharedValue(0);
	const reduced = useEffectiveReducedMotion();
	const pan = usePanGesture({
		activeOffsetX: LEFT_ONLY,
		failOffsetY: SCROLLS,
		onDeactivate: () => {
			reveal.set(spring("settle", 0, reduced));
		},
		onUpdate: (e) => {
			reveal.set(Math.min(MAX, Math.max(0, -e.translationX * DRAG)));
		},
	});
	return { pan, reveal };
}

/** A message with its time waiting off the right edge. Mine slide over to make room. */
export function TimeReveal({
	children,
	mine,
	reveal,
	time,
}: {
	children: ReactNode;
	mine: boolean;
	reveal: SharedValue<number>;
	time: string;
}) {
	const row = useAnimatedStyle(() => ({
		transform: [{ translateX: mine ? -reveal.get() : 0 }],
	}));
	const stamp = useAnimatedStyle(() => ({
		opacity: interpolate(reveal.get(), STAMP_FADES_IN, [0, 1], "clamp"),
		transform: [{ translateX: STAMP - reveal.get() }],
	}));
	return (
		<>
			<Animated.View
				accessibilityElementsHidden
				className="absolute top-0 right-0 bottom-0 justify-center pr-3"
				importantForAccessibility="no-hide-descendants"
				style={[{ width: STAMP }, stamp]}
			>
				<AppText
					className="text-right text-[11px]"
					color="muted"
					variant="caption"
				>
					{time}
				</AppText>
			</Animated.View>
			<Animated.View style={row}>{children}</Animated.View>
		</>
	);
}
