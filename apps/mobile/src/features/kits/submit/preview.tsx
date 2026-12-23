import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { KitPile } from "@/components/support-kit/kit-pile";
import { MakerLine } from "@/components/support-kit/maker-line";
import { RemixLine } from "@/components/support-kit/remix-line";
import { forLine, needsLine } from "@/components/support-kit/support-kit-model";
import { ItemFace } from "../items/item-face";
import { KIT_SUBMIT } from "./copy";
import { useKitForShelf } from "./submit-data";
import { previewItems, previewMaker } from "./submit-model";

const PILE = 112;

/** The kit exactly as the shelf will show it: every word anyone will read. */
export function Preview() {
	const { campus, firstName, shelf, start } = useKitForShelf();
	const { kit } = shelf;
	const items = previewItems(kit);
	return (
		<View className="gap-3">
			<View className="gap-1 px-1">
				<AppText accessibilityRole="header" variant="headline">
					{KIT_SUBMIT.preview.title}
				</AppText>
				<AppText color="muted" variant="footnote">
					{KIT_SUBMIT.preview.line}
				</AppText>
			</View>
			<View
				className="gap-6 rounded-card border border-border p-4"
				testID="kit-submit-preview"
			>
				<View className="items-center gap-2">
					<KitPile coverKey={kit.coverKey} size={PILE} />
					<AppText center className="mt-2" variant="headline">
						{kit.name}
					</AppText>
					<MakerLine
						center
						maker={previewMaker(start.makerType, firstName, campus)}
						variant="callout"
					/>
					<RemixLine center kit={start} />
					<AppText center color="subtle" variant="footnote">
						{needsLine(start.needs, items.length)}
					</AppText>
					<AppText center color="muted" variant="callout">
						{forLine(kit.forWhen)}
					</AppText>
				</View>
				{items.map((item) => (
					<View
						className="gap-3 border-separator border-t pt-4"
						key={item.itemKey}
					>
						<ItemFace item={item} />
					</View>
				))}
			</View>
		</View>
	);
}
