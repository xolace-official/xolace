import type { ReactNode } from "react";
import { View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { KEYBOARD_GAP } from "@/lib/keyboard/keyboard-lift-math";

const FLEX_1 = { flex: 1 };
const FOOT = 16;

interface Props {
	children: ReactNode;
	footer: ReactNode;
}

export function KeyboardStep({ children, footer }: Props) {
	return (
		<KeyboardAvoidingView
			automaticOffset
			behavior="padding"
			keyboardVerticalOffset={KEYBOARD_GAP - FOOT}
			style={FLEX_1}
		>
			<View className="flex-1 px-6 pt-6">{children}</View>
			<View className="gap-1 px-6 pt-3" style={{ paddingBottom: FOOT }}>
				{footer}
			</View>
		</KeyboardAvoidingView>
	);
}
