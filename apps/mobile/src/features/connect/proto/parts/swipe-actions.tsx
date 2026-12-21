// PROTOTYPE (throwaway, #1275). The round buttons beside a swiped row. They grow in as the row
// travels; with a full swipe on, pulling past the arm point (rakazo's max(55% of the width,
// rail + 24)) arms the outermost one: it rides the row's edge and swells, the others fade, and a
// tap of haptics says letting go will fire it.
import type { ComponentProps } from "react";
import { useWindowDimensions, View } from "react-native";
import Animated, {
	interpolate,
	runOnJS,
	type SharedValue,
	useAnimatedReaction,
	useAnimatedStyle,
	useSharedValue,
	withSpring,
	withTiming,
} from "react-native-reanimated";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { cn } from "@/lib/cn";
import { useTokenColor } from "@/lib/use-token-color";

export interface SwipeAction {
	icon: string;
	key: string;
	label: string;
	onPress: () => void;
	tone: "accent" | "quiet" | "ember";
}

export const SLOT = 56;
const BG = {
	accent: "bg-accent",
	ember: "bg-ember",
	quiet: "bg-muted",
};

export function Actions({
	actions,
	onPress,
	progress,
	translation,
	side,
	onArm,
}: {
	actions: SwipeAction[];
	onPress: (a: SwipeAction) => void;
	progress: SharedValue<number>;
	translation: SharedValue<number>;
	side: "leading" | "trailing";
	/** Set for a full swipe: told when the arm point is crossed either way. */
	onArm?: (armed: boolean) => void;
}) {
	const { width } = useWindowDimensions();
	const rail = actions.length * SLOT + 8;
	const armAt = Math.max(width * 0.55, rail + 24);
	const armed = useSharedValue(0);
	useAnimatedReaction(
		() => {
			if (!onArm) {
				return false;
			}
			const t = translation.get();
			return side === "trailing" ? t < -armAt : t > armAt;
		},
		(now, before) => {
			if (before !== null && now !== before) {
				armed.set(withSpring(now ? 1 : 0, { damping: 18, stiffness: 260 }));
				if (onArm) {
					runOnJS(onArm)(now);
				}
			}
		}
	);
	const grow = useAnimatedStyle(() => {
		const p = progress.get();
		return {
			opacity: interpolate(p, [0.15, 0.7], [0, 1], "clamp"),
			transform: [{ scale: interpolate(p, [0, 1], [0.4, 1], "clamp") }],
		};
	});
	const others = useAnimatedStyle(() => ({
		opacity: withTiming(armed.get() > 0.5 ? 0.3 : 1, { duration: 140 }),
	}));
	// The outermost button follows the row's edge once the row passes the rail.
	const primary = useAnimatedStyle(() => {
		const past = Math.max(0, Math.abs(translation.get()) - rail);
		const dir = side === "trailing" ? -1 : 1;
		return {
			transform: [
				{ translateX: dir * past * armed.get() },
				{ scale: 1 + 0.18 * armed.get() },
			],
		};
	});
	const outer = side === "trailing" ? actions.length - 1 : 0;
	return (
		<View className="flex-row items-center px-1">
			{actions.map((a, i) => (
				<Animated.View
					key={a.key}
					style={[{ width: SLOT, zIndex: i === outer ? 1 : 0 }, grow]}
				>
					<Animated.View style={onArm && (i === outer ? primary : others)}>
						<ActionButton action={a} onPress={onPress} />
					</Animated.View>
				</Animated.View>
			))}
		</View>
	);
}

function ActionButton({
	action: a,
	onPress,
}: {
	action: SwipeAction;
	onPress: (a: SwipeAction) => void;
}) {
	const ink = useTokenColor("accent-foreground");
	return (
		<PressScale
			accessibilityLabel={a.label}
			className="items-center"
			onPress={() => onPress(a)}
		>
			<View
				className={cn(
					"size-11 items-center justify-center rounded-full",
					BG[a.tone]
				)}
			>
				<Icon
					color={ink}
					name={a.icon as ComponentProps<typeof Icon>["name"]}
					size={18}
				/>
			</View>
		</PressScale>
	);
}
