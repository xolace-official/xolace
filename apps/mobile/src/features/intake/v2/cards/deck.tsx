import type { ReactNode } from "react";
import { useReanimatedKeyboardAnimation } from "react-native-keyboard-controller";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { useSafeAreaFrame } from "react-native-safe-area-context";
import { spring } from "@/design/springs";
import {
	type IntakeLayout,
	PEEK,
	SORTING_SCALE,
	TYPING_LIFT,
	TYPING_MIN_HEIGHT,
} from "@/features/intake/v2/cards/layout";
import { Sheet } from "@/features/intake/v2/cards/sheet";
import { useShuffle, wrap } from "@/features/intake/v2/cards/use-shuffle";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";

const PAPERS = [
	require("@/assets/images/intake/card-gold.webp"),
	require("@/assets/images/intake/card-lavender.webp"),
	require("@/assets/images/intake/card-rose.webp"),
	require("@/assets/images/intake/card-frost.webp"),
] as const;

export type DeckPlace = "away" | "open" | "typing" | "sorting";

interface Props {
	/** What is written on each question's card, by its index; null leaves it blank. */
	children: (index: number) => ReactNode;
	layout: IntakeLayout;
	place: DeckPlace;
	/** The question on top. Those before it have been dealt away. */
	top: number;
}

/** The pastel cards every intake step is written on, from the first word to the last question. */
export function Deck({ children, layout, place, top }: Props) {
	const reduced = useEffectiveReducedMotion();
	const screen = useSafeAreaFrame();
	const keyboard = useReanimatedKeyboardAnimation();
	const { dealt, lifted } = useShuffle(place === "sorting" && !reduced);

	const typing = place === "typing";
	const away = place === "away";
	const scale = place === "sorting" ? SORTING_SCALE : 1;
	const { card } = layout;
	const at = typing ? layout.typing : card;
	const down = away ? screen.height - at.top + PEEK : 0;

	const frame = useAnimatedStyle(() => {
		const room = screen.height + keyboard.height.get() - at.top - PEEK / 2;
		const lift = typing
			? Math.min(Math.max(TYPING_MIN_HEIGHT - room, 0), TYPING_LIFT)
			: 0;
		return {
			height: spring(
				"glide",
				typing ? Math.min(at.height, room + lift) : at.height,
				reduced
			),
			top: spring("glide", at.top - lift, reduced),
			transform: [
				{ translateY: spring("glide", down, reduced) },
				{ scale: spring("glide", scale, reduced) },
			],
		};
	});

	return (
		<Animated.View
			pointerEvents={away ? "none" : "box-none"}
			style={[
				{ left: card.left, position: "absolute", width: card.width },
				frame,
			]}
		>
			{PAPERS.map((paper, i) => {
				const index = wrap(i - dealt);
				return (
					<Sheet
						depth={index - top}
						goneX={layout.goneX}
						key={paper}
						lifted={lifted === i}
						paper={paper}
						reduced={reduced}
					>
						{children(index)}
					</Sheet>
				);
			})}
		</Animated.View>
	);
}
