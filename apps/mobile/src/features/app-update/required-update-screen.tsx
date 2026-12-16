import * as Linking from "expo-linking";
import { useRouter } from "expo-router";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SheetButton } from "@/components/settings-kit/sheet-button";
import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { STORE_URL } from "@/lib/constants/links";
import { playSoftPress } from "@/lib/haptics";
import { REQUIRED_UPDATE_COPY as COPY } from "./copy";
import { REQUIRED_UPDATE_HELP_PATH } from "./required-update-model";

const BOTTOM = 24;

/**
 * The only screen an app below the minimum supported version can reach (the
 * root's `(update-required)` group): a way to the store, and the bundled
 * crisis lines, which never sit behind an update.
 */
export function RequiredUpdateScreen() {
	const router = useRouter();
	const insets = useSafeAreaInsets();
	return (
		<View
			className="flex-1 justify-center bg-background px-6"
			style={{ paddingBottom: Math.max(insets.bottom, BOTTOM) }}
		>
			<AppText accessibilityRole="header" variant="title">
				{COPY.title}
			</AppText>
			<AppText className="mt-2" color="muted" variant="body">
				{COPY.description}
			</AppText>
			<View className="mt-7 gap-2">
				<SheetButton
					label={COPY.primaryLabel}
					onPress={() => {
						if (STORE_URL) {
							Linking.openURL(STORE_URL);
						}
					}}
					primary
				/>
				<PressScale
					accessibilityHint={COPY.needHelpHint}
					accessibilityLabel={COPY.needHelp}
					accessibilityRole="link"
					className="min-h-11 items-center justify-center px-4"
					haptic={playSoftPress}
					onPress={() =>
						router.push({
							params: { from: "update_required" },
							pathname: REQUIRED_UPDATE_HELP_PATH,
						})
					}
				>
					<AppText color="accent" variant="callout" weight="semibold">
						{COPY.needHelp}
					</AppText>
				</PressScale>
			</View>
		</View>
	);
}
