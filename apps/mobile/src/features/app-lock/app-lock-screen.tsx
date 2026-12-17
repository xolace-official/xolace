import { useThemeColor } from "heroui-native";
import { View, type ViewInstance } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { CtaButton } from "@/components/shared/cta-button";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { useAppLock } from "@/features/app-lock/app-lock-data";
import { APP_LOCK_COPY as C } from "@/features/app-lock/copy";
import { playSoftPress } from "@/lib/haptics";
import { useScreenReaderFocus } from "@/lib/use-screen-reader-focus";

const BOTTOM = 24;
const LOCK_ICON = { android: "lock", ios: "lock.fill" } as const;

/**
 * What the cover draws: the lock and its two actions, Unlock and Need help now, nothing of
 * the app. While the setting loads (a cold start) it's the bare background, under the
 * launch cover.
 */
export function AppLockScreen({
	onNeedHelp,
	backFromHelp = false,
}: {
	onNeedHelp: () => void;
	/** Shown again as help closes: the screen reader goes back to Need help now. */
	backFromHelp?: boolean;
}) {
	const { state, actions } = useAppLock();
	const needHelp = useScreenReaderFocus<ViewInstance>(backFromHelp);
	const insets = useSafeAreaInsets();
	const muted = useThemeColor("muted");
	if (state.status === "loading") {
		return <View className="flex-1 bg-background" />;
	}
	return (
		<View
			className="flex-1 justify-center bg-background px-gutter"
			style={{ paddingBottom: Math.max(insets.bottom, BOTTOM) }}
			testID="app-lock-screen"
		>
			<View className="items-center">
				<Icon color={muted} name={LOCK_ICON} size={34} />
				<AppText
					accessibilityRole="header"
					className="mt-module text-center"
					variant="title"
				>
					{C.title}
				</AppText>
				<AppText className="mt-2 text-center" color="muted" variant="body">
					{state.message ? C.messages[state.message] : C.subtitle}
				</AppText>
			</View>
			<View className="mt-section">
				{/* Busy while the prompt is up; a cancel leaves it here, and nothing prompts again. */}
				<CtaButton
					busy={state.unlocking}
					label={state.unlocking ? C.unlocking : C.unlock}
					onPress={actions.unlock}
				/>
				<PressScale
					accessibilityHint={C.needHelpHint}
					accessibilityLabel={C.needHelp}
					accessibilityRole="button"
					className="mt-3 min-h-11 items-center justify-center self-center px-4"
					haptic={playSoftPress}
					onPress={onNeedHelp}
					ref={needHelp}
					testID="app-lock-need-help"
				>
					<AppText color="accent" variant="callout" weight="semibold">
						{C.needHelp}
					</AppText>
				</PressScale>
			</View>
		</View>
	);
}
