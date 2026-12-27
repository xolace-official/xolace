import type { ReactNode } from "react";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
	interpolate,
	useAnimatedStyle,
	useSharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { Icon } from "@/components/shared/icon";
import { spring } from "@/design/springs";
import { tap } from "@/lib/haptics";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { useTokenColor } from "@/lib/use-token-color";

const ARROW = {
	android: "reply",
	ios: "arrowshape.turn.up.left.fill",
} as const;
/** Let go past here and it is a reply. */
const FAR_ENOUGH = 64;
const MAX = 96;
/** How much of the drag it still follows after that. */
const PAST = 0.25;
const ARROW_SHOWS = [16, FAR_ENOUGH];
/** Only a drag to the right counts: to the left are the times, up and down a scroll. */
const RIGHT_ONLY: [number, number] = [-1000, 14];
const SCROLLS: [number, number] = [-12, 12];
/** A drag from the edge of the screen goes back. */
const NOT_THE_EDGE = { left: -24 };

/** Drag a message right to reply to it. Without `onReply`, it stays where it is. */
export function SwipeToReply({
	children,
	onReply,
}: {
	children: ReactNode;
	onReply?: () => void;
}) {
	const moved = useSharedValue(0);
	const far = useSharedValue(false);
	const reduced = useEffectiveReducedMotion();
	const color = useTokenColor("muted");
	const reply = () => onReply?.();
	const pan = usePanGesture({
		activeOffsetX: RIGHT_ONLY,
		enabled: onReply !== undefined,
		failOffsetY: SCROLLS,
		hitSlop: NOT_THE_EDGE,
		onDeactivate: (e) => {
			if (far.get() && !e.canceled) {
				scheduleOnRN(reply);
			}
			far.set(false);
			moved.set(spring("settle", 0, reduced));
		},
		onUpdate: (e) => {
			const by = Math.max(0, e.translationX);
			const past = Math.max(0, by - FAR_ENOUGH);
			moved.set(Math.min(MAX, by - past + past * PAST));
			const isFar = by >= FAR_ENOUGH;
			if (isFar && !far.get()) {
				scheduleOnRN(tap);
			}
			far.set(isFar);
		},
	});
	const row = useAnimatedStyle(() => ({
		transform: [{ translateX: moved.get() }],
	}));
	const arrow = useAnimatedStyle(() => ({
		opacity: interpolate(moved.get(), ARROW_SHOWS, [0, 1], "clamp"),
		transform: [
			{ scale: interpolate(moved.get(), ARROW_SHOWS, [0.5, 1], "clamp") },
		],
	}));
	return (
		<GestureDetector gesture={pan}>
			<Animated.View>
				<Animated.View
					accessibilityElementsHidden
					className="absolute top-0 bottom-0 left-5 justify-center"
					importantForAccessibility="no-hide-descendants"
					style={arrow}
				>
					<Icon color={color} name={ARROW} size={18} />
				</Animated.View>
				<Animated.View style={row}>{children}</Animated.View>
			</Animated.View>
		</GestureDetector>
	);
}
