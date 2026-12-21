// PROTOTYPE (throwaway, #1271). The behaviour every variant's bubble shares: long-press
// measures it and opens the menu, a fresh message arrives once with motion, and a jump
// target flashes. In D the long-press is a held pan instead, so the same finger can
// slide onto the menu and let go to pick (the open menu reads it through `pointer`).
import { type ReactNode, useRef } from "react";
import { Pressable, View, type ViewInstance } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
	FadeIn,
	FadeInDown,
	useAnimatedStyle,
	withTiming,
	ZoomIn,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { PLAY_AS_CHOSEN } from "@/design/springs";
import { playAffirmativePress } from "@/lib/haptics";
import { useProto } from "../proto-context";
import type { ProtoMessage } from "../proto-model";
import { isD } from "../use-proto-thread";

// B's quick rise from the composer; D borrows it.
const RISE = FadeInDown.duration(200);
const ARRIVE = {
	blend: RISE,
	calm: FadeIn.duration(520),
	droid: RISE,
	flat: RISE,
	imessage: ZoomIn.springify().dampingRatio(0.78).duration(380),
	native: RISE,
	signal: RISE,
} as const;

export function PressTarget({
	message,
	children,
	className,
}: {
	message: ProtoMessage;
	children: ReactNode;
	className?: string;
}) {
	const { openMenu, mountedAt, pointer, reduced, variant, highlight } =
		useProto();
	const ref = useRef<ViewInstance>(null);
	const fresh = message.at > mountedAt;
	const lit = highlight === message.id;
	const glow = useAnimatedStyle(() => ({
		opacity: withTiming(lit ? 0.3 : 0, { duration: lit ? 160 : 600 }),
	}));
	const disabled = message.deleted || message.removed;
	const open = () => {
		const node = ref.current;
		// biome-ignore lint/suspicious/noUnnecessaryConditions: tsc types the ref nullable; Biome's inference doesn't.
		if (!node) {
			return;
		}
		node.measureInWindow((x, y, width, height) => {
			playAffirmativePress();
			openMenu(message, { height, width, x, y });
		});
	};
	const slide = (x: number, y: number) => pointer.current?.move(x, y);
	const lift = () => pointer.current?.end();
	const held = isD(variant);
	// Fails if the finger moves before 260 ms, so the list still scrolls and swipes.
	const hold = usePanGesture({
		activateAfterLongPress: 260,
		enabled: held && !disabled,
		onActivate: () => {
			scheduleOnRN(open);
		},
		onDeactivate: () => {
			scheduleOnRN(lift);
		},
		onUpdate: (e) => {
			scheduleOnRN(slide, e.absoluteX, e.absoluteY);
		},
	});
	return (
		<Animated.View
			className={className}
			entering={
				fresh && !reduced
					? ARRIVE[variant].reduceMotion(PLAY_AS_CHOSEN.reduceMotion)
					: undefined
			}
		>
			<GestureDetector gesture={hold}>
				<Pressable
					delayLongPress={260}
					disabled={disabled}
					onLongPress={held ? undefined : open}
				>
					<View collapsable={false} ref={ref}>
						{children}
						<Animated.View
							className="pointer-events-none absolute inset-0 rounded-[20px] bg-accent"
							style={glow}
						/>
					</View>
				</Pressable>
			</GestureDetector>
		</Animated.View>
	);
}
