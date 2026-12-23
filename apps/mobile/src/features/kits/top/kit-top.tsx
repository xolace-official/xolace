import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { KitPile } from "@/components/support-kit/kit-pile";
import { MakerLine } from "@/components/support-kit/maker-line";
import { RemixLine } from "@/components/support-kit/remix-line";
import { forLine, needsLine } from "@/components/support-kit/support-kit-model";
import { UncheckedLine } from "@/components/support-kit/unchecked-line";
import { useReadyKit } from "../kit-page-data";
import { AddControl } from "./add-control";
import { ShareControl } from "./share-control";

const PILE = 132;

/** The page's top: the stacked cover, name, maker, needs, "For …", Add and Share; one that was taken down has nothing to add. */
export function KitTop() {
	const { kit, linkOnly, takenDown } = useReadyKit();
	return (
		<View className="items-center gap-2 px-6 pt-2">
			<KitPile coverKey={kit.coverKey} size={PILE} />
			<AppText center className="mt-2" variant="headlineL">
				{kit.name}
			</AppText>
			<MakerLine center maker={kit.maker} variant="callout" />
			{linkOnly ? <UncheckedLine center /> : null}
			<RemixLine center kit={kit} />
			{takenDown ? null : (
				<AppText center color="subtle" variant="footnote">
					{needsLine(kit.needs, kit.items.length)}
				</AppText>
			)}
			<AppText center color="muted" variant="callout">
				{forLine(kit.forWhen)}
			</AppText>
			{takenDown ? null : (
				<View className="mt-2 flex-row flex-wrap items-center justify-center gap-2">
					<AddControl />
					<ShareControl />
				</View>
			)}
		</View>
	);
}
