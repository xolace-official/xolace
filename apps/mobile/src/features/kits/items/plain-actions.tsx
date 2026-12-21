import { View } from "react-native";
import type { KitPageItem } from "@/components/support-kit/support-kit-model";
import { KIT_PAGE } from "../copy";
import { useKitPageScreen, useReadyKit } from "../kit-page-data";
import { ItemButton } from "./item-button";
import { offersDidIt, plainActionOf } from "./plain-item-model";
import { ReachOutAction } from "./reach-out-action";
import { TimerAction } from "./timer-action";

/**
 * What a plain item does once the kit is theirs: its timer or reach out slot,
 * and "I did it" on any item drawn as plain. Nothing before the kit is added.
 */
export function PlainActions({
	index,
	item,
}: {
	index: number;
	item: KitPageItem;
}) {
	const { actions } = useKitPageScreen();
	const { contacts, installed } = useReadyKit();
	const action = plainActionOf(item, installed, contacts);
	const didIt = offersDidIt(item, installed);
	if (!(action || didIt)) {
		return null;
	}
	return (
		<View className="gap-2">
			{action?.kind === "timer" ? (
				<TimerAction index={index} item={item} minutes={action.minutes} />
			) : null}
			{action?.kind === "reach_out" ? (
				<ReachOutAction
					fill={action.fill}
					index={index}
					item={item}
					slot={action.slot}
				/>
			) : null}
			{didIt ? (
				<ItemButton
					label={KIT_PAGE.item.plain.didIt}
					onPress={() => actions.didIt(item)}
					quiet
					testID={`kit-item-did-it-${index}`}
				/>
			) : null}
		</View>
	);
}
