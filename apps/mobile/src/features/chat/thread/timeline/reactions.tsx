import { View } from "react-native";
import Animated, {
	LayoutAnimationConfig,
	ZoomIn,
	ZoomOut,
} from "react-native-reanimated";
import { AppText } from "@/components/shared/app-text";
import { PLAY_AS_CHOSEN } from "@/design/springs";
import { cn } from "@/lib/cn";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import type { MessageRow } from "./rows";

const { reduceMotion } = PLAY_AS_CHOSEN;
/** Once the menu it was picked in has gone. */
export const POP = ZoomIn.springify()
	.dampingRatio(0.5)
	.delay(220)
	.reduceMotion(reduceMotion);
const DROP = ZoomOut.duration(160).reduceMotion(reduceMotion);
/** How far they come in over the bubble. More would cover its text. */
const OVER = 16;
const OVER_BIG = 6;

/**
 * In the upper corner of the bubble, on the side the thread has room, where they grow away from the
 * text. The bubble makes room above for them. A screen reader hears them with the message.
 */
export function Reactions({
	row: { big, mine, reactions = [] },
}: {
	row: MessageRow;
}) {
	const reduced = useEffectiveReducedMotion();
	const over = big ? OVER_BIG : OVER;
	return (
		<LayoutAnimationConfig skipEntering>
			<View
				className={cn(
					"absolute -top-3.5 w-0",
					mine ? "flex-row-reverse" : "flex-row"
				)}
				pointerEvents="none"
				// Not `left: "100%"`: that is of the width a bubble may have, not of its own.
				style={mine ? { left: over } : { right: over }}
			>
				{reactions.map((one, index) => {
					// Two people can choose the same one.
					const nth = reactions
						.slice(0, index)
						.filter((other) => other.emoji === one.emoji).length;
					return (
						<Animated.View
							className={cn(
								"-mx-0.5 h-7 w-7 items-center justify-center rounded-full border-2 border-background",
								one.mine ? "bg-accent" : "bg-surface-secondary"
							)}
							entering={reduced ? undefined : POP}
							exiting={reduced ? undefined : DROP}
							key={`${one.mine ? "mine" : "theirs"} ${one.emoji} ${nth}`}
							testID="reaction"
						>
							<AppText
								allowFontScaling={false}
								className="text-[13px] leading-[18px]"
								variant="body"
							>
								{one.emoji}
							</AppText>
						</Animated.View>
					);
				})}
			</View>
		</LayoutAnimationConfig>
	);
}
