import { Platform, type TextInstance, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { BackButton } from "@/components/shared/back-button";
import type { IconName } from "@/components/shared/icon";
import { COPY } from "@/features/care/help/copy";
import { useHelpScreen } from "@/features/care/help/help-data";
import { HelpScreen } from "@/features/care/help/help-screen";
import { playSoftPress } from "@/lib/haptics";
import { useScreenReaderFocus } from "@/lib/use-screen-reader-focus";

const CLOSE: IconName = { android: "close", ios: "xmark" };

/**
 * Crisis help with its own header and close, for a host outside the router: the app lock's
 * cover, where a route would open beneath it. Its route twin gets the header from its stack.
 * A line that can't open is said here, under the header, since toasts wait while locked.
 * It swaps in where the screen reader was, so the reader moves to its heading.
 */
export function HelpPanel({ onClose }: { onClose: () => void }) {
	const { state } = useHelpScreen();
	const insets = useSafeAreaInsets();
	const heading = useScreenReaderFocus<TextInstance>(true);
	return (
		<View
			className="flex-1 bg-background"
			style={{
				paddingBottom: Platform.OS === "android" ? insets.bottom : 0,
				paddingTop: insets.top,
			}}
			testID="help-panel"
		>
			<View className="flex-row items-center justify-between gap-3 px-4 pt-2 pb-3">
				<AppText
					accessibilityRole="header"
					className="flex-1"
					ref={heading}
					variant="title"
				>
					{COPY.title}
				</AppText>
				<BackButton
					haptic={playSoftPress}
					icon={CLOSE}
					label={COPY.close}
					onPress={onClose}
				/>
			</View>
			{state.notice ? (
				<View className="mx-4 mb-2 rounded-row bg-danger-wash px-4 py-3">
					<AppText color="dangerInk" variant="callout" weight="semibold">
						{state.notice}
					</AppText>
				</View>
			) : null}
			<HelpScreen />
		</View>
	);
}
