import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { NO_AUTOCAPTURE } from "@/lib/no-autocapture";
import { KIT_PAGE } from "../copy";
import { useKitPageScreen, useReadyKit } from "../kit-page-data";
import { SafetyFooter } from "./safety-footer";

/** The quiet report line (#1247), then the fixed safety footer every kit page carries. */
export function KitFooter() {
	const { actions } = useKitPageScreen();
	const { isMaker } = useReadyKit();
	return (
		<View className="gap-5 px-gutter">
			{isMaker ? null : (
				<View {...NO_AUTOCAPTURE}>
					<PressScale
						accessibilityRole="button"
						className="self-start py-1"
						hitSlop={8}
						onPress={actions.report}
					>
						<AppText color="muted" variant="footnote">
							{`${KIT_PAGE.report.ask} `}
							<AppText color="accent" variant="footnote">
								{KIT_PAGE.report.link}
							</AppText>
						</AppText>
					</PressScale>
				</View>
			)}
			<SafetyFooter onGetHelp={actions.getHelp} />
		</View>
	);
}
