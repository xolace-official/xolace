import { View } from "react-native";
import { SettingsCard } from "@/components/settings-kit/parts";
import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { REMEMBER_COPY as C } from "@/features/remember/copy";
import { useRememberScreen } from "@/features/remember/remember-data";

/** Opens Forget a topic (#1081): say what it's about, and see what goes first. */
export function ForgetTopicRow() {
	const { actions } = useRememberScreen();
	return (
		<View className="mt-7">
			<SettingsCard>
				<PressScale
					accessibilityHint={C.topic.entryHint}
					accessibilityRole="button"
					className="px-4 py-3.5"
					onPress={actions.openTopic}
					scaleTo={1}
					testID="remember-forget-topic"
				>
					<AppText
						className="text-[16px] text-danger leading-[22px]"
						variant="body"
						weight="medium"
					>
						{C.topic.entry}
					</AppText>
					<AppText
						className="mt-1 text-[12.5px] text-foreground/50 leading-4"
						variant="footnote"
					>
						{C.topic.entryHint}
					</AppText>
				</PressScale>
			</SettingsCard>
		</View>
	);
}
