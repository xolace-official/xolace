import type { ReactNode } from "react";
import { View } from "react-native";
import Animated, {
	Easing,
	FadeIn,
	FadeOut,
	useAnimatedStyle,
	withTiming,
} from "react-native-reanimated";
import { Image } from "@/components/shared/styled";
import { shortFade } from "@/design/entering";
import { EASE_OUT, PLAY_AS_CHOSEN, REDUCED_FADE_MS } from "@/design/springs";
import { DECK_SIZE } from "@/features/intake/v2/cards/layout";
import { useTokenColor } from "@/lib/use-token-color";

const MOVE_MS = 520;
const LEAVE_MS = 460;
const WORDS_IN_DELAY_MS = 60;
const WORDS_IN_MS = 240;
const WORDS_OUT_MS = 160;

const MOVE = { duration: MOVE_MS, easing: EASE_OUT, ...PLAY_AS_CHOSEN };
/** Slower off the mark than the rest, so the answered card is seen to go. */
const LEAVE = {
	duration: LEAVE_MS,
	easing: Easing.bezier(0.35, 0, 0.5, 1),
	...PLAY_AS_CHOSEN,
};

/** Where a card lies by how many are on top of it; the third is hidden behind the second. */
const BEHIND = [
	{ opacity: 1, scale: 1, y: 0 },
	{ opacity: 1, scale: 0.94, y: 20 },
	{ opacity: 1, scale: 0.88, y: 39 },
	{ opacity: 0, scale: 0.88, y: 39 },
] as const;
const LIFTED = { opacity: 1, rotate: 13, scale: 1, x: 330, y: -34 };
const GONE = { opacity: 1, rotate: -14, scale: 1, y: -60 };

function poseOf(depth: number, lifted: boolean, goneX: number) {
	if (lifted) {
		return LIFTED;
	}
	if (depth < 0) {
		return { ...GONE, x: goneX };
	}
	const behind = BEHIND[Math.min(depth, BEHIND.length - 1)] ?? BEHIND[0];
	return { ...behind, rotate: 0, x: 0 };
}

interface SheetProps {
	children: ReactNode;
	depth: number;
	/** How far left a dealt card goes to be off the screen. */
	goneX: number;
	lifted: boolean;
	paper: number;
	reduced: boolean;
}

/** One card of the deck, lying where `depth` puts it: 0 on top, under 0 dealt away. */
export function Sheet({
	children,
	depth,
	goneX,
	lifted,
	paper,
	reduced,
}: SheetProps) {
	const shadow = useTokenColor("intake-shadow");
	const pose = poseOf(depth, lifted, goneX);
	const move = depth < 0 ? LEAVE : MOVE;
	const style = useAnimatedStyle(() => {
		const to = (value: number) => (reduced ? value : withTiming(value, move));
		return {
			opacity: withTiming(pose.opacity, {
				duration: reduced ? REDUCED_FADE_MS : MOVE_MS,
				...PLAY_AS_CHOSEN,
			}),
			transform: [
				{ translateX: to(pose.x) },
				{ translateY: to(pose.y) },
				{
					rotate: reduced
						? `${pose.rotate}deg`
						: withTiming(`${pose.rotate}deg`, move),
				},
				{ scale: to(pose.scale) },
			],
		};
	});
	const onTop = depth === 0 && !lifted;
	return (
		<Animated.View
			accessibilityElementsHidden={!onTop}
			className="absolute inset-0 rounded-[40px] border-continuous"
			importantForAccessibility={onTop ? "auto" : "no-hide-descendants"}
			pointerEvents={onTop ? "box-none" : "none"}
			style={[
				{
					boxShadow: `0px 18px 40px ${shadow}`,
					transformOrigin: "50% 100%",
					zIndex: lifted || depth < 0 ? DECK_SIZE + 1 : DECK_SIZE - depth,
				},
				style,
			]}
		>
			<View className="absolute inset-0 overflow-hidden rounded-[40px] border-continuous">
				<Image className="absolute inset-0" contentFit="fill" source={paper} />
			</View>
			{children ? (
				<Animated.View
					className="flex-1"
					entering={
						reduced
							? shortFade()
							: FadeIn.delay(WORDS_IN_DELAY_MS)
									.duration(WORDS_IN_MS)
									.reduceMotion(PLAY_AS_CHOSEN.reduceMotion)
					}
					exiting={FadeOut.duration(WORDS_OUT_MS).reduceMotion(
						PLAY_AS_CHOSEN.reduceMotion
					)}
				>
					{children}
				</Animated.View>
			) : null}
		</Animated.View>
	);
}
