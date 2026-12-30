import type { ReactNode } from "react";
import { Pressable, type ViewStyle } from "react-native";
import { Presets } from "react-native-pulsar";
import Animated, {
	useAnimatedStyle,
	useSharedValue,
	withTiming,
} from "react-native-reanimated";
import { S } from "@/components/settings-kit/settings-layout";
import { PLAY_AS_CHOSEN } from "@/design/springs";
import { cn } from "@/lib/cn";

const FADE_BACK = { duration: S.pressFadeMs, ...PLAY_AS_CHOSEN };

export function TintPress({
	children,
	disabled,
	onPress,
	tint = "bg-surface-secondary",
	className,
	style,
	accessibilityLabel,
	accessibilityRole = "button",
	accessibilityState,
	testID,
}: {
	children: ReactNode;
	disabled?: boolean;
	onPress?: () => void;
	tint?: string;
	className?: string;
	style?: ViewStyle;
	accessibilityLabel?: string;
	accessibilityRole?: "button" | "radio";
	accessibilityState?: {
		checked?: boolean;
		disabled?: boolean;
		selected?: boolean;
	};
	/** For E2E flows (Argent selects by it). */
	testID?: string;
}) {
	const down = useSharedValue(0);
	const under = useAnimatedStyle(() => ({ opacity: down.get() }));
	return (
		<Pressable
			accessibilityLabel={accessibilityLabel}
			accessibilityRole={accessibilityRole}
			accessibilityState={accessibilityState}
			className={className}
			disabled={disabled}
			onPress={() => {
				Presets.System.selection();
				onPress?.();
			}}
			onPressIn={() => down.set(1)}
			onPressOut={() => down.set(withTiming(0, FADE_BACK))}
			style={style}
			testID={testID}
		>
			<Animated.View
				className={cn("absolute inset-0", tint)}
				pointerEvents="none"
				style={under}
			/>
			{children}
		</Pressable>
	);
}
