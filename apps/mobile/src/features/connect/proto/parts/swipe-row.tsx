// PROTOTYPE (throwaway, #1275). A row's swipe actions, leading and trailing, each revealed and
// then tapped (a scroll that strays sideways never acts). One open row at a time.
import { type ComponentProps, type ReactNode, useRef } from "react";
import { View } from "react-native";
import ReanimatedSwipeable, {
	type SwipeableMethods,
} from "react-native-gesture-handler/ReanimatedSwipeable";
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

const WIDTH = 78;
const BG = {
	accent: "bg-accent",
	ember: "bg-ember",
	quiet: "bg-foreground/55",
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
	const press = (a: SwipeAction) => {
		playSoftPress();
		ref.current?.close();
		a.onPress();
	};
	return (
		<ReanimatedSwipeable
			friction={2}
			leftThreshold={WIDTH / 2}
			onSwipeableWillOpen={() => {
				if (open !== ref.current) {
					open?.close();
				}
				open = ref.current;
			}}
			overshootLeft={false}
			overshootRight={false}
			ref={ref}
			renderLeftActions={
				leading.length > 0
					? () => <Actions actions={leading} onPress={press} />
					: undefined
			}
			renderRightActions={
				trailing.length > 0
					? () => <Actions actions={trailing} onPress={press} />
					: undefined
			}
			rightThreshold={WIDTH / 2}
		>
			{children}
		</ReanimatedSwipeable>
	);
}

function Actions({
	actions,
	onPress,
}: {
	actions: SwipeAction[];
	onPress: (a: SwipeAction) => void;
}) {
	const ink = useTokenColor("accent-foreground");
	return (
		<View className="flex-row">
			{actions.map((a) => (
				<PressScale
					className={cn("h-full items-center justify-center gap-1", BG[a.tone])}
					key={a.key}
					onPress={() => onPress(a)}
					style={{ width: WIDTH }}
				>
					<Icon
						color={ink}
						name={a.icon as ComponentProps<typeof Icon>["name"]}
						size={20}
					/>
					<AppText color="accentForeground" variant="caption" weight="semibold">
						{a.label}
					</AppText>
				</PressScale>
			))}
		</View>
	);
}
