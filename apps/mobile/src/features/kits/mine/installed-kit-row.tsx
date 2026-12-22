import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { KIT_UPDATE } from "../update/copy";
import { KitRow } from "./kit-row";
import { useYourKitsScreen } from "./your-kits-data";
import type { InstalledRow } from "./your-kits-model";

/** A kit they added, with an Update badge once its maker sent a newer version (#1243). */
export function InstalledKitRow({
	index,
	row: { installId, kit, update },
}: {
	index: number;
	row: InstalledRow;
}) {
	const { actions } = useYourKitsScreen();
	return (
		<View className="flex-row items-center gap-2">
			<View className="flex-1">
				<KitRow
					kit={kit}
					onPress={() => actions.openKit(kit.id)}
					testID={`your-kits-installed-${index}`}
				/>
			</View>
			{update ? (
				<PressScale
					accessibilityLabel={KIT_UPDATE.badgeLabel(kit.name)}
					accessibilityRole="button"
					className="rounded-full bg-accent-wash px-3 py-2"
					hitSlop={6}
					onPress={() => actions.openUpdate(installId)}
					testID={`your-kits-update-${index}`}
				>
					<AppText color="accentInk" variant="footnote" weight="semibold">
						{KIT_UPDATE.badge}
					</AppText>
				</PressScale>
			) : null}
		</View>
	);
}
