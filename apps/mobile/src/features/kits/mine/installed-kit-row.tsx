import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { KIT_UPDATE } from "../update/copy";
import { KitListRow } from "./kit-list-row";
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
		<KitListRow
			kit={kit}
			onPress={() => actions.openKit(kit.id)}
			testID={`your-kits-installed-${index}`}
			trailing={
				update ? (
					<PressScale
						accessibilityLabel={KIT_UPDATE.badgeLabel(kit.name)}
						accessibilityRole="button"
						className="rounded-full bg-accent-wash px-3 py-1.5"
						hitSlop={8}
						onPress={() => actions.openUpdate(installId)}
						testID={`your-kits-update-${index}`}
					>
						<AppText color="accentInk" variant="footnote" weight="semibold">
							{KIT_UPDATE.badge}
						</AppText>
					</PressScale>
				) : null
			}
		/>
	);
}
