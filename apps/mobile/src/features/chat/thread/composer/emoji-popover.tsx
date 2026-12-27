import { Pressable, View } from "react-native";
import Animated, {
	type SharedValue,
	useAnimatedStyle,
} from "react-native-reanimated";
import { tap } from "@/lib/haptics";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { COPY } from "../../copy";
import { EmojiGrid } from "../../emoji/emoji-grid";
import { comes, Surface } from "../menu/surface";
import { useClosing } from "../menu/use-closing";

const SIZE = { height: 280, width: 300 };
const RADIUS = 24;
const COMES = comes(0.85);

/**
 * The emoji grid over the composer. It stays open for more than one, until a tap outside it. The
 * keyboard, up or not, stays as it is.
 */
export function EmojiPopover({
	above,
	onClose,
	onPick,
}: {
	/** How tall the composer under it is. */
	above: SharedValue<number>;
	onClose: () => void;
	onPick: (emoji: string) => void;
}) {
	const reduced = useEffectiveReducedMotion();
	useClosing(onClose);
	const sits = useAnimatedStyle(() => ({ bottom: above.get() }));
	return (
		<Animated.View
			className="absolute inset-x-0 top-0 items-end justify-end px-3"
			style={sits}
		>
			<Pressable
				accessibilityLabel={COPY.menu.close}
				accessibilityRole="button"
				className="absolute inset-0"
				onPress={onClose}
				testID="emoji-close"
			/>
			<Animated.View style={SIZE} {...COMES(reduced)}>
				<Surface radius={RADIUS} />
				{/* What is under it here isn't blurred, and would show through the glass. */}
				<View className="absolute inset-0 rounded-[24px] bg-background/90" />
				<EmojiGrid
					onPick={(emoji) => {
						tap();
						onPick(emoji);
					}}
					radius={RADIUS}
					width={SIZE.width}
				/>
			</Animated.View>
		</Animated.View>
	);
}
