import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { MakerLine } from "@/components/support-kit/maker-line";
import { useTokenColor } from "@/lib/use-token-color";
import { KIT_PAGE } from "../copy";
import { useKitPageScreen, useReadyKit } from "../kit-page-data";

/**
 * Who made the kit: "Made by" and their credit, with the vouched mark
 * where it applies. A Xolacer's credit opens their profile (#1246).
 */
export function MakerCard() {
	const { actions } = useKitPageScreen();
	const { kit, isMaker, xolacerProfileId } = useReadyKit();
	const ink = useTokenColor("accent-ink");
	return (
		<View className="mx-gutter flex-row items-center gap-3 rounded-card bg-surface p-4">
			<View className="h-11 w-11 items-center justify-center rounded-full bg-accent-wash">
				<Icon
					color={ink}
					name={{ android: "person", ios: "person.fill" }}
					size={18}
				/>
			</View>
			<View className="flex-1 gap-0.5">
				<AppText color="muted" variant="caption">
					{isMaker ? KIT_PAGE.yours : KIT_PAGE.madeBy}
				</AppText>
				<MakerLine
					maker={kit.maker}
					onOpenMaker={xolacerProfileId ? actions.openMaker : undefined}
					variant="callout"
				/>
			</View>
		</View>
	);
}
