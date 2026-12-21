// PROTOTYPE (throwaway, #1275). A row's swipe actions, the way iOS 26 Messages and Telegram draw
// them: while the row slides it lifts into a rounded card, and its actions are round buttons
// (label underneath) that grow in beside it as the row travels. Reveal, then tap. One open row.
import { type ComponentProps, type ReactNode, useRef, useState } from "react";
import { View } from "react-native";
import ReanimatedSwipeable, {
	type SwipeableMethods,
} from "react-native-gesture-handler/ReanimatedSwipeable";
import Animated, {
	interpolate,
	type SharedValue,
	useAnimatedStyle,
} from "react-native-reanimated";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { cn } from "@/lib/cn";
import { playSoftPress } from "@/lib/haptics";
import { useTokenColor } from "@/lib/use-token-color";

export interface SwipeAction {
	icon: string;
	key: string;
	label: string;
	onPress: () => void;
	tone: "accent" | "quiet" | "ember";
}

const SLOT = 66;
const BG = {
	accent: "bg-accent",
	ember: "bg-ember",
	quiet: "bg-muted",
};

let open: SwipeableMethods | null = null;
export const closeOpenRow = () => {
	open?.close();
	open = null;
};

export function SwipeRow({
	leading = [],
	trailing = [],
	children,
}: {
	leading?: SwipeAction[];
	trailing?: SwipeAction[];
	children: ReactNode;
}) {
	const ref = useRef<SwipeableMethods | null>(null);
	const [lifted, setLifted] = useState(false);
	const press = (a: SwipeAction) => {
		playSoftPress();
		ref.current?.close();
		a.onPress();
	};
	return (
		<ReanimatedSwipeable
			friction={1.6}
			leftThreshold={SLOT / 2}
			onSwipeableClose={() => setLifted(false)}
			onSwipeableOpenStartDrag={() => setLifted(true)}
			onSwipeableWillOpen={() => {
				if (open !== ref.current) {
					open?.close();
				}
				open = ref.current;
			}}
			overshootFriction={6}
			ref={ref}
			renderLeftActions={
				leading.length > 0
					? (progress) => (
							<Actions actions={leading} onPress={press} progress={progress} />
						)
					: undefined
			}
			renderRightActions={
				trailing.length > 0
					? (progress) => (
							<Actions actions={trailing} onPress={press} progress={progress} />
						)
					: undefined
			}
			rightThreshold={SLOT / 2}
		>
			<View className={cn(lifted && "overflow-hidden rounded-[26px]")}>
				{children}
				{lifted ? (
					<View
						className="absolute inset-0 bg-foreground/6"
						pointerEvents="none"
					/>
				) : null}
			</View>
		</ReanimatedSwipeable>
	);
}

function Actions({
	actions,
	onPress,
	progress,
}: {
	actions: SwipeAction[];
	onPress: (a: SwipeAction) => void;
	progress: SharedValue<number>;
}) {
	const grow = useAnimatedStyle(() => {
		const p = progress.get();
		return {
			opacity: interpolate(p, [0.15, 0.7], [0, 1], "clamp"),
			transform: [{ scale: interpolate(p, [0, 1], [0.4, 1], "clamp") }],
		};
	});
	return (
		<View className="flex-row items-center px-1">
			{actions.map((a) => (
				<Animated.View key={a.key} style={[{ width: SLOT }, grow]}>
					<ActionButton action={a} onPress={onPress} />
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
			className="items-center gap-0.5"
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
			<AppText color="muted" variant="caption">
				{a.label}
			</AppText>
		</PressScale>
	);
}
