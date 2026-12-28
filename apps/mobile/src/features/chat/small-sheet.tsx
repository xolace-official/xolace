import type { ReactNode } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";

/** iOS already ends a sheet some way below what it holds. */
const BELOW = { android: 16, ios: 8 };

/** Around what a small sheet over a chat, or the chats, holds. */
export function SheetBody({ children }: { children: ReactNode }) {
	const insets = useSafeAreaInsets();
	return (
		<View
			className="gap-6 px-gutter pt-8"
			style={{
				paddingBottom:
					process.env.EXPO_OS === "ios"
						? BELOW.ios
						: insets.bottom + BELOW.android,
			}}
		>
			{children}
		</View>
	);
}

/** A sheet's lesser button. */
export function Quiet({
	disabled = false,
	label,
	onPress,
	testID,
}: {
	disabled?: boolean;
	label: string;
	onPress: () => void;
	testID: string;
}) {
	return (
		<PressScale
			accessibilityRole="button"
			className="min-h-12 items-center justify-center px-6 py-2"
			disabled={disabled}
			onPress={onPress}
			testID={testID}
		>
			<AppText center color="muted" variant="body" weight="semibold">
				{label}
			</AppText>
		</PressScale>
	);
}
