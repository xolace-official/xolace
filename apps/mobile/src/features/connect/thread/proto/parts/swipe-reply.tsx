// PROTOTYPE (throwaway, #1271). Drag a message right to quote it: the bubble follows
// the finger with resistance, a reply arrow fades in, one haptic tick at the threshold.
// In the iMessage variant every row also slides left with the list-wide time reveal.
import type { ReactNode } from "react";
import { View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
	interpolate,
	useAnimatedStyle,
	useSharedValue,
	withSpring,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { Icon } from "@/components/shared/icon";
import { PLAY_AS_CHOSEN } from "@/design/springs";
import { playTextureSelect } from "@/lib/haptics";
import { useTokenColor } from "@/lib/use-token-color";
import { useProto } from "../proto-context";
import { chromeOf } from "../use-proto-thread";

const THRESHOLD = 64;
const MAX = 96;
const BACK = { dampingRatio: 0.8, duration: 320, ...PLAY_AS_CHOSEN };

export function SwipeReply({
	children,
	enabled,
	mine,
	onReply,
	time,
}: {
	children: ReactNode;
	enabled: boolean;
	mine: boolean;
	onReply: () => void;
	time?: ReactNode;
}) {
	const { reveal, variant } = useProto();
	const tied = chromeOf(variant) === "imessage";
	const x = useSharedValue(0);
	const armed = useSharedValue(false);
	const muted = useTokenColor("muted");
	const pan = usePanGesture({
		activeOffsetX: [-1000, 14],
		enabled,
		failOffsetY: [-12, 12],
		onDeactivate: () => {
			if (armed.get()) {
				scheduleOnRN(onReply);
			}
			armed.set(false);
			x.set(withSpring(0, BACK));
		},
		onUpdate: (e) => {
			const t = Math.max(0, e.translationX);
			const eased = t < THRESHOLD ? t : THRESHOLD + (t - THRESHOLD) * 0.25;
			x.set(Math.min(eased, MAX));
			const over = t >= THRESHOLD;
			if (over !== armed.get()) {
				armed.set(over);
				if (over) {
					scheduleOnRN(playTextureSelect);
				}
			}
		},
	});
	const row = useAnimatedStyle(() => ({
		transform: [
			{
				translateX: x.get() - (tied && mine ? reveal.get() : 0),
			},
		],
	}));
	const arrow = useAnimatedStyle(() => ({
		opacity: interpolate(x.get(), [16, THRESHOLD], [0, 1], "clamp"),
		transform: [
			{ scale: interpolate(x.get(), [16, THRESHOLD], [0.5, 1], "clamp") },
		],
	}));
	const stamp = useAnimatedStyle(() => ({
		opacity: interpolate(reveal.get(), [10, 60], [0, 1], "clamp"),
		transform: [{ translateX: 70 - reveal.get() }],
	}));
	return (
		<View>
			<Animated.View
				className="absolute top-0 bottom-0 left-3 justify-center"
				style={arrow}
			>
				<Icon
					color={muted}
					name={{ android: "reply", ios: "arrowshape.turn.up.left.fill" }}
					size={18}
				/>
			</Animated.View>
			{time && tied ? (
				<Animated.View
					className="absolute top-0 right-0 bottom-0 w-[70px] justify-center pr-3"
					style={stamp}
				>
					{time}
				</Animated.View>
			) : null}
			<GestureDetector gesture={pan}>
				<Animated.View style={row}>{children}</Animated.View>
			</GestureDetector>
		</View>
	);
}
