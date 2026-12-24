import { useHeaderHeight } from "expo-router/react-navigation";
import { type ComponentProps, type ReactNode, useState } from "react";
import { View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import Animated from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { cn } from "@/lib/cn";
import { KEYBOARD_GAP } from "@/lib/keyboard/keyboard-lift-math";
import {
	useKeyboardLift,
	useLiftStyle,
} from "@/lib/keyboard/use-keyboard-lift";

const IOS = process.env.EXPO_OS === "ios";
/** A field's own padding and the line that explains it. */
const UNDER_FIELD = 40;

/**
 * A scrolling form under a native header, and the bar under it when it has one. The bar rides the
 * keyboard `KEYBOARD_GAP` above it and rests that far above the safe area; the
 * focused field stays in view above both. In a page sheet it needs no more.
 */
export function KeyboardForm({
	children,
	contentClassName,
	footer,
	footerClassName,
	underField = UNDER_FIELD,
	...scroll
}: Omit<
	ComponentProps<typeof KeyboardAwareScrollView>,
	"bottomOffset" | "contentContainerClassName" | "extraKeyboardSpace"
> & {
	children: ReactNode;
	contentClassName?: string;
	footer?: ReactNode;
	footerClassName?: string;
	/** Room kept in view under a focused field, for what belongs to it. */
	underField?: number;
}) {
	const insets = useSafeAreaInsets();
	const header = useHeaderHeight();
	const lift = useKeyboardLift(insets.bottom + KEYBOARD_GAP);
	const liftStyle = useLiftStyle(lift);
	const [footerHeight, setFooterHeight] = useState(lift.rest);
	const barOverGap = footer ? footerHeight - lift.rest : 0;
	return (
		<View className="flex-1">
			<KeyboardAwareScrollView
				bottomOffset={KEYBOARD_GAP + barOverGap + underField}
				// Padding, not UIKit's inset: the keyboard's scroll view takes offset 0 for the top,
				// so a form that opens as another's keyboard closes would slide under its header.
				contentContainerStyle={{ paddingTop: IOS ? header : 0 }}
				contentInsetAdjustmentBehavior="never"
				extraKeyboardSpace={footer ? KEYBOARD_GAP - lift.rest : 0}
				keyboardDismissMode="interactive"
				keyboardShouldPersistTaps="handled"
				{...scroll}
			>
				<View className={contentClassName}>{children}</View>
			</KeyboardAwareScrollView>
			{footer ? (
				<Animated.View
					onLayout={(e) => setFooterHeight(e.nativeEvent.layout.height)}
					style={liftStyle}
				>
					<View
						className={cn("bg-background px-gutter pt-3", footerClassName)}
						style={{ paddingBottom: lift.rest }}
					>
						{footer}
					</View>
					{/* iOS's keyboard is see-through: the bar's colour, not the form, shows behind it. */}
					<View
						className="absolute inset-x-0 top-full h-screen bg-background"
						pointerEvents="none"
					/>
				</Animated.View>
			) : null}
		</View>
	);
}
