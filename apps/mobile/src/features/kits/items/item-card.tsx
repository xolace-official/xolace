import { View } from "react-native";
import type { KitPageItem } from "@/components/support-kit/support-kit-model";
import { KIT_PAGE } from "../copy";
import { useKitPageScreen, useReadyKit } from "../kit-page-data";
import { itemOpen } from "../kit-page-model";
import { InstalledItemActions } from "./installed-item-actions";
import { ItemButton } from "./item-button";
import { ItemFace } from "./item-face";
import { PlainActions } from "./plain-actions";

/** The item's button, by what it opens; none for one that opens nothing. */
function OpenButton({ item, index }: { item: KitPageItem; index: number }) {
	const { actions } = useKitPageScreen();
	const { installed } = useReadyKit();
	const open = itemOpen(item, installed);
	if (!open) {
		return null;
	}
	return (
		<ItemButton
			label={KIT_PAGE.item.open[open.kind]}
			onPress={() => actions.openItem(item)}
			testID={`kit-item-open-${index}`}
		/>
	);
}

/**
 * One kit item as a card: what it is, when to use it, its steps, how to tell, and
 * a button to open its content, or on their copy a plain item's actions and
 * Remove (or Add it back). Content that's gone draws as a plain item marked
 * unavailable.
 */
export function ItemCard({
	index,
	item,
	width,
}: {
	index: number;
	item: KitPageItem;
	width: number;
}) {
	return (
		<View
			className="rounded-card border border-border bg-surface p-4 shadow-card"
			style={{ width }}
		>
			<View className="gap-3.5">
				<ItemFace item={item} />
			</View>
			{/* The row stretches every card to the tallest: the spare room goes above the buttons, never under them. */}
			<View className="mt-auto gap-2 pt-5">
				<OpenButton index={index} item={item} />
				<PlainActions index={index} item={item} />
				<InstalledItemActions index={index} item={item} />
			</View>
		</View>
	);
}
