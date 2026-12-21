import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { useTokenColor } from "@/lib/use-token-color";
import { KIT_PAGE } from "../copy";
import { useKitPageScreen } from "../kit-page-data";

/**
 * The quiet report line, then the fixed safety footer every kit page carries:
 * tips from people, not treatment, and a way to crisis help.
 */
export function KitFooter() {
	const { actions } = useKitPageScreen();
	const danger = useTokenColor("danger-ink");
	return (
		<View className="gap-5 px-gutter">
			{/* Quiet and not yet tappable: reporting a kit lands with #1247. */}
			<AppText color="muted" variant="footnote">
				{`${KIT_PAGE.report.ask} `}
				<AppText color="accent" variant="footnote">
					{KIT_PAGE.report.link}
				</AppText>
			</AppText>
			<View className="gap-2 border-border border-t pt-4">
				<AppText color="muted" variant="footnote">
					{KIT_PAGE.disclaimer}
				</AppText>
				<PressScale
					accessibilityRole="link"
					className="flex-row items-center gap-1.5"
					onPress={actions.getHelp}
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
		</View>
	);
}
