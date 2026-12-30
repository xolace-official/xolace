import type { ReactNode } from "react";
import { Modal, Pressable, useWindowDimensions, View } from "react-native";
import { useReanimatedKeyboardAnimation } from "react-native-keyboard-controller";
import Animated, {
	useAnimatedStyle,
	useSharedValue,
} from "react-native-reanimated";
import { AppText } from "@/components/shared/app-text";
import { GlassButton } from "@/components/shared/glass-button";
import { cn } from "@/lib/cn";
import { KEYBOARD_GAP } from "@/lib/keyboard/keyboard-lift-math";
import { useClosesOnTap } from "@/lib/open-boxes";

interface Props {
	cancel: string;
	children: ReactNode;
	desc: string;
	gap?: number;
	ok: string;
	okDisabled?: boolean;
	onCancel: () => void;
	onOk: () => void;
	open: boolean;
	title: string;
	top?: number;
}

const BUTTON =
	"h-11.5 flex-1 items-center justify-center rounded-[14px] border-continuous";
const BUTTON_TEXT = "text-[16px] leading-[21px]";
const GAP = 18;
const TOP = 210;

export function SettingsDialog({
	open,
	title,
	desc,
	children,
	cancel,
	ok,
	okDisabled = false,
	gap = GAP,
	top = TOP,
	onCancel,
	onOk,
}: Props) {
	useClosesOnTap(open, onCancel);
	const { height: windowHeight } = useWindowDimensions();
	const { height: keyboard } = useReanimatedKeyboardAnimation();
	const dialogHeight = useSharedValue(0);
	// Only a small phone needs it: there the keyboard would cover the buttons.
	const clearKeyboard = useAnimatedStyle(() => {
		const keyboardTop = windowHeight + keyboard.get();
		const over = top + dialogHeight.get() + KEYBOARD_GAP - keyboardTop;
		return { transform: [{ translateY: -Math.max(0, over) }] };
	});
	return (
		<Modal
			animationType="fade"
			onRequestClose={onCancel}
			statusBarTranslucent
			transparent
			visible={open}
		>
			<View className="flex-1 bg-scrim">
				<Animated.View
					accessibilityViewIsModal
					className="absolute right-6 left-6 rounded-[24px] border-continuous bg-surface px-5 pt-5 pb-4 shadow-dialog"
					onLayout={(e) => dialogHeight.set(e.nativeEvent.layout.height)}
					style={[{ top }, clearKeyboard]}
				>
					<AppText
						accessibilityRole="header"
						className="text-[20px] leading-[25px]"
						variant="body"
						weight="bold"
					>
						{title}
					</AppText>
					<AppText
						className="mt-1 text-[14.5px] text-foreground/62 leading-[20.3px]"
						variant="body"
					>
						{desc}
					</AppText>
					{children}
					<View className="flex-row gap-2" style={{ marginTop: gap }}>
						<Pressable
							accessibilityRole="button"
							className={cn(BUTTON, "bg-surface-secondary")}
							onPress={onCancel}
						>
							<AppText className={BUTTON_TEXT} variant="body" weight="semibold">
								{cancel}
							</AppText>
						</Pressable>
						<GlassButton
							accessibilityState={{ disabled: okDisabled }}
							className={cn(BUTTON, okDisabled ? "opacity-40" : "opacity-100")}
							disabled={okDisabled}
							fill="accent"
							onPress={onOk}
						>
							<AppText
								className={BUTTON_TEXT}
								color="accentForeground"
								variant="body"
								weight="semibold"
							>
								{ok}
							</AppText>
						</GlassButton>
					</View>
				</Animated.View>
			</View>
		</Modal>
	);
}

export const fieldBorder = (bad: boolean) =>
	bad ? "border-danger" : "border-accent";
