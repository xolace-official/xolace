import { ActivityIndicator, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { REPORT } from "./report/copy";

/** Under a request, and under a Xolacer's page: what can be done about the person. */
export function Against({
	blocking = false,
	busy = false,
	name,
	needs,
	onBlock,
	onReport,
}: {
	blocking?: boolean;
	/** Something else they did here is on its way. */
	busy?: boolean;
	name: string;
	needs?: string;
	onBlock: () => void;
	onReport: () => void;
}) {
	const off = needs !== undefined || blocking || busy;
	const button = (label: string, onPress: () => void, testID: string) => (
		<PressScale
			accessibilityHint={needs}
			accessibilityLabel={label}
			accessibilityState={{ disabled: off }}
			className="min-h-11 items-center justify-center px-4 py-2"
			disabled={off}
			onPress={onPress}
			style={off ? { opacity: 0.5 } : undefined}
			testID={testID}
		>
			<AppText center color="dangerInk" variant="callout" weight="semibold">
				{label}
			</AppText>
		</PressScale>
	);
	return (
		<View className="items-center">
			{button(REPORT.them(name), onReport, "against-report")}
			{blocking ? (
				<View className="min-h-11 justify-center">
					<ActivityIndicator accessibilityLabel={REPORT.blockThem(name)} />
				</View>
			) : (
				button(REPORT.blockThem(name), onBlock, "against-block")
			)}
		</View>
	);
}
