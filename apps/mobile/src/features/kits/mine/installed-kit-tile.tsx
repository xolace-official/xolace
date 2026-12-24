import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { SUPPORT_KIT } from "@/components/support-kit/copy";
import { KitCover } from "@/components/support-kit/kit-cover";
import { MakerLine } from "@/components/support-kit/maker-line";
import { RemixLine } from "@/components/support-kit/remix-line";
import { remixLine } from "@/components/support-kit/support-kit-model";
import { UncheckedLine } from "@/components/support-kit/unchecked-line";
import { KIT_UPDATE } from "../update/copy";
import { useYourKitsScreen } from "./your-kits-data";
import type { InstalledRow } from "./your-kits-model";

const COVER = 52;

/**
 * A kit they added, as a tile of the grid: its cover, name and maker, opening
 * its page, with an Update badge once its maker sent a newer version (#1243).
 */
export function InstalledKitTile({
	index,
	row: { installId, kit, update },
	width,
}: {
	index: number;
	row: InstalledRow;
	width: number;
}) {
	const { actions } = useYourKitsScreen();
	const unchecked = kit.linkOnly === true;
	return (
		<PressScale
			accessibilityLabel={[
				kit.name,
				unchecked ? SUPPORT_KIT.sharedByLink : null,
				remixLine(kit),
			]
				.filter(Boolean)
				.join(". ")}
			accessibilityRole="button"
			card
			className="gap-3 rounded-card border border-border bg-surface p-3.5 shadow-card"
			onPress={() => actions.openKit(kit.id)}
			style={{ width }}
			testID={`your-kits-installed-${index}`}
		>
			<View className="flex-row items-start justify-between">
				<KitCover coverKey={kit.coverKey} lit size={COVER} />
				{update ? (
					<PressScale
						accessibilityLabel={KIT_UPDATE.badgeLabel(kit.name)}
						accessibilityRole="button"
						className="rounded-full bg-accent-wash px-2.5 py-1.5"
						hitSlop={8}
						onPress={() => actions.openUpdate(installId)}
						testID={`your-kits-update-${index}`}
					>
						<AppText color="accentInk" variant="caption" weight="semibold">
							{KIT_UPDATE.badge}
						</AppText>
					</PressScale>
				) : null}
			</View>
			<View className="gap-0.5">
				<AppText numberOfLines={2} variant="callout" weight="semibold">
					{kit.name}
				</AppText>
				<MakerLine maker={kit.maker} />
				{unchecked ? <UncheckedLine /> : null}
				<RemixLine kit={kit} />
			</View>
		</PressScale>
	);
}
