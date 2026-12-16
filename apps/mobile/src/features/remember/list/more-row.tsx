import { ActivityIndicator, View } from "react-native";
import { SettingsCard } from "@/components/settings-kit/parts";
import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { REMEMBER_COPY as C } from "@/features/remember/copy";
import { useRememberScreen } from "@/features/remember/remember-data";
import type { More } from "@/features/remember/remember-model";

/** Their older items, a page at a time: a row to ask for more, a load while it comes. */
export function MoreRow({ more }: { more: More }) {
	const { actions } = useRememberScreen();
	if (more === "done") {
		return null;
	}
	return (
		<View className="mt-7">
			{more === "loading" ? (
				<ActivityIndicator testID="remember-loading-more" />
			) : (
				<SettingsCard>
					<PressScale
						accessibilityRole="button"
						className="items-center px-4 py-3.5"
						onPress={actions.loadMore}
						scaleTo={1}
						testID="remember-load-more"
					>
						<AppText
							className="text-[16px] text-accent leading-[22px]"
							variant="body"
							weight="medium"
						>
							{C.actions.showMore}
						</AppText>
					</PressScale>
				</SettingsCard>
			)}
		</View>
	);
}
