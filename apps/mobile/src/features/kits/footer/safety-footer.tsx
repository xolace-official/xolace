import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { useTokenColor } from "@/lib/use-token-color";
import { KIT_PAGE } from "../copy";

/** Under every kit and the shelf: tips from people, not treatment, and a way to crisis help. */
export function SafetyFooter({ onGetHelp }: { onGetHelp: () => void }) {
	const danger = useTokenColor("danger-ink");
	return (
		<View className="gap-2 border-border border-t pt-4">
			<AppText color="muted" variant="footnote">
				{KIT_PAGE.disclaimer}
			</AppText>
			<PressScale
				accessibilityRole="link"
				className="flex-row items-center gap-1.5"
				onPress={onGetHelp}
			>
				<Icon
					color={danger}
					name={{ android: "sos", ios: "cross.case.fill" }}
					size={14}
				/>
				<AppText color="dangerInk" variant="footnote" weight="semibold">
					{KIT_PAGE.crisis}
				</AppText>
			</PressScale>
		</View>
	);
}
