import { Pressable, View } from "react-native";
import Animated, {
	type SharedValue,
	useAnimatedStyle,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { tap } from "@/lib/haptics";
import { useKeyboardLift } from "@/lib/keyboard/use-keyboard-lift";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { COPY } from "../../copy";
import { EmojiGrid } from "../../emoji/emoji-grid";
import { headerHeight } from "../header/thread-header";
import { GRID } from "../menu/menu-layout";
import { comes, PANEL_RADIUS, Surface } from "../menu/surface";
import { useClosing } from "../menu/use-closing";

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
	const { keyboard } = useKeyboardLift();
	const header = headerHeight(useSafeAreaInsets().top);
	// The keyboard lifts all of this, its top included, and the grid must stay below the header.
	const sits = useAnimatedStyle(() => ({
		bottom: above.get(),
		paddingTop: header + keyboard.get(),
	}));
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
			<Animated.View className="shrink" style={GRID} {...COMES(reduced)}>
				<Surface radius={PANEL_RADIUS} />
				{/* What is under it here isn't blurred, and would show through the glass. */}
				<View className="absolute inset-0 rounded-card bg-background/90" />
				<EmojiGrid
					onPick={(emoji) => {
						tap();
						onPick(emoji);
					}}
					radius={PANEL_RADIUS}
					width={GRID.width}
				/>
			</Animated.View>
		</Animated.View>
	);
}
