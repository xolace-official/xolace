import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { KIT_PAGE } from "../copy";
import { useKitPageScreen } from "../kit-page-data";
import { SafetyFooter } from "./safety-footer";

/** The quiet report line, then the fixed safety footer every kit page carries. */
export function KitFooter() {
	const { actions } = useKitPageScreen();
	return (
		<View className="gap-5 px-gutter">
			{/* Quiet and not yet tappable: reporting a kit lands with #1247. */}
			<AppText color="muted" variant="footnote">
				{`${KIT_PAGE.report.ask} `}
				<AppText color="accent" variant="footnote">
					{KIT_PAGE.report.link}
				</AppText>
			</AppText>
			<SafetyFooter onGetHelp={actions.getHelp} />
		</View>
	);
}
