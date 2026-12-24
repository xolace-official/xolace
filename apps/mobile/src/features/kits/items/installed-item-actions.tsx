import { Alert, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import type { KitPageItem } from "@/components/support-kit/support-kit-model";
import { KIT_PAGE } from "../copy";
import { useKitPageScreen, useReadyKit } from "../kit-page-data";
import { itemChanging, itemOnInstalledKit } from "../kit-page-model";
import { askUnchecked } from "../top/unchecked";
import { ItemButton } from "./item-button";
import { ItemWords } from "./item-words";

const COPY = KIT_PAGE.item.remove;

/**
 * An item's place on their copy (#1236): Edit and a quiet Remove, behind a
 * confirm, side by side while it's theirs; once removed, a line saying so and Add it back. Nothing
 * before the kit is added. Adding back on a kit Xolace hasn't checked asks
 * first. While a change runs the buttons are disabled, and
 * the item changing says so.
 */
export function InstalledItemActions({
	index,
	item,
}: {
	index: number;
	item: KitPageItem;
}) {
	const { actions } = useKitPageScreen();
	const { changing, installed, isMaker, unchecked } = useReadyKit();
	const place = itemOnInstalledKit(installed, item.itemKey);
	const now = itemChanging(changing, item.itemKey);

	if (place === "removed") {
		const addBack = () => actions.restoreItem(item);
		return (
			<View className="gap-2">
				<AppText color="muted" variant="footnote">
					{COPY.removed}
				</AppText>
				<ItemButton
					disabled={now !== null}
					label={now === "adding_back" ? COPY.addingBack : COPY.addBack}
					onPress={unchecked ? () => askUnchecked(addBack) : addBack}
					testID={`kit-item-add-back-${index}`}
				/>
			</View>
		);
	}
	if (place !== "kept") {
		return null;
	}
	const ask = () =>
		Alert.alert(
			COPY.title,
			isMaker ? COPY.bodyMade : COPY.body,
			[
				{ style: "cancel", text: COPY.cancel },
				{
					onPress: () => actions.removeItem(item),
					style: "destructive",
					text: COPY.confirm,
				},
			],
			{ cancelable: true }
		);
	// Alone on a maker's card it has the room to say it in full.
	const idle = isMaker ? COPY.button : COPY.short;
	const removeLabel = now === "removing" ? COPY.removing : idle;
	return (
		<View className="gap-2">
			<ItemWords index={index} item={item} />
			<View className="flex-row gap-2">
				{isMaker ? null : (
					<ItemButton
						className="flex-1"
						disabled={now !== null}
						label={KIT_PAGE.item.edit}
						onPress={() => actions.editItem(item)}
						quiet
						testID={`kit-item-edit-${index}`}
					/>
				)}
				<ItemButton
					className="flex-1"
					disabled={now !== null}
					label={removeLabel}
					onPress={ask}
					quiet
					says={now === "removing" ? COPY.removing : COPY.button}
					testID={`kit-item-remove-${index}`}
				/>
			</View>
		</View>
	);
}
