import { Alert } from "react-native";
import { AppText } from "@/components/shared/app-text";
import type { KitPageItem } from "@/components/support-kit/support-kit-model";
import { KIT_PAGE } from "../copy";
import { useKitPageScreen, useReadyKit } from "../kit-page-data";
import { itemChanging, itemMarks } from "../kit-page-model";
import { ItemButton } from "./item-button";

const COPY = KIT_PAGE.item;

/**
 * Whose words an item on their copy has (#1243): Edit puts it in their own, and
 * one they edited can go back to the maker's, behind a confirm. A maker edits
 * the kit instead, from the menu.
 */
export function ItemWords({
	index,
	item,
}: {
	index: number;
	item: KitPageItem;
}) {
	const { actions } = useKitPageScreen();
	const { changing, installed, isMaker } = useReadyKit();
	const { dropped, edited } = itemMarks(installed, item.itemKey);
	const now = itemChanging(changing, item.itemKey);
	const ask = () =>
		Alert.alert(
			COPY.makers.title,
			COPY.makers.body,
			[
				{ style: "cancel", text: COPY.makers.cancel },
				{
					onPress: () => actions.takeMakers(item),
					style: "destructive",
					text: COPY.makers.confirm,
				},
			],
			{ cancelable: true }
		);
	return (
		<>
			{dropped ? (
				<AppText color="muted" variant="footnote">
					{COPY.dropped}
				</AppText>
			) : null}
			{edited && !isMaker ? (
				<>
					<AppText color="muted" variant="footnote">
						{COPY.edited}
					</AppText>
					<ItemButton
						disabled={now !== null}
						label={
							now === "taking_makers" ? COPY.makers.taking : COPY.makers.button
						}
						onPress={ask}
						quiet
						testID={`kit-item-use-makers-${index}`}
					/>
				</>
			) : null}
			{isMaker ? null : (
				<ItemButton
					disabled={now !== null}
					label={COPY.edit}
					onPress={() => actions.editItem(item)}
					quiet
					testID={`kit-item-edit-${index}`}
				/>
			)}
		</>
	);
}
