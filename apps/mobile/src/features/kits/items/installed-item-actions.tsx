import { Alert, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import type { KitPageItem } from "@/components/support-kit/support-kit-model";
import { KIT_PAGE } from "../copy";
import { useKitPageScreen, useReadyKit } from "../kit-page-data";
import { itemOnInstalledKit } from "../kit-page-model";
import { ItemButton } from "./item-button";

const COPY = KIT_PAGE.item.remove;

/**
 * An item's place on their copy (#1236): a quiet Remove, behind a confirm,
 * while it's theirs; once removed, a line saying so and Add it back. Nothing
 * before the kit is added.
 */
export function InstalledItemActions({
	index,
	item,
}: {
	index: number;
	item: KitPageItem;
}) {
	const { actions } = useKitPageScreen();
	const { installed } = useReadyKit();
	const place = itemOnInstalledKit(installed, item.itemKey);

	if (place === "removed") {
		return (
			<View className="gap-2">
				<AppText color="muted" variant="footnote">
					{COPY.removed}
				</AppText>
				<ItemButton
					label={COPY.addBack}
					onPress={() => actions.restoreItem(item)}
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
			COPY.body,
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
	return (
		<ItemButton
			label={COPY.button}
			onPress={ask}
			quiet
			testID={`kit-item-remove-${index}`}
		/>
	);
}
