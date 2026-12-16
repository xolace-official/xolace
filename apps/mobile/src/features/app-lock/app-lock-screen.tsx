import { useThemeColor } from "heroui-native";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SheetButton } from "@/components/settings-kit/sheet-button";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { useAppLock } from "@/features/app-lock/app-lock-data";
import { APP_LOCK_COPY as C } from "@/features/app-lock/copy";

const BOTTOM = 24;
const LOCK_ICON = { android: "lock", ios: "lock.fill" } as const;

/**
 * What the cover draws: the lock and an Unlock button, nothing of the app. While the
 * setting loads (a cold start) it's the bare background, under the launch cover.
 */
export function AppLockScreen() {
	const { state, actions } = useAppLock();
	const insets = useSafeAreaInsets();
	const muted = useThemeColor("muted");
	if (state.status === "loading") {
		return <View className="flex-1 bg-background" />;
	}
	return (
		<View
			className="flex-1 justify-center bg-background px-6"
			style={{ paddingBottom: Math.max(insets.bottom, BOTTOM) }}
			testID="app-lock-screen"
		>
			<View className="items-center">
				<Icon color={muted} name={LOCK_ICON} size={34} />
				<AppText
					accessibilityRole="header"
					className="mt-5 text-center"
					variant="title"
				>
					{C.title}
				</AppText>
				<AppText className="mt-2 text-center" color="muted" variant="body">
					{state.message ? C.messages[state.message] : C.subtitle}
				</AppText>
			</View>
			<View className="mt-8">
				{/* Busy while the prompt is up; a cancel leaves it here, and nothing prompts again. */}
				<SheetButton
					busy={state.unlocking}
					label={state.unlocking ? C.unlocking : C.unlock}
					onPress={actions.unlock}
					primary
				/>
			</View>
		</View>
	);
}
