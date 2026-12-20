import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import type { KitPageItem } from "@/components/support-kit/support-kit-model";
import { KIT_PAGE } from "../copy";
import { useKitPageScreen } from "../kit-page-data";
import { ItemButton } from "./item-button";
import type { ReachOutFill } from "./plain-item-model";

const COPY = KIT_PAGE.item.plain;

/**
 * A reach out slot: the person it holds, and the way through to them (a
 * contact's call or message; Messages for one of their people, whose number
 * Xolace never holds). Unfilled, the item still works, with no action.
 */
export function ReachOutAction({
	fill,
	index,
	item,
	slot,
}: {
	fill: ReachOutFill | null;
	index: number;
	item: KitPageItem;
	slot: string;
}) {
	const { actions } = useKitPageScreen();
	const choose = () => actions.fillReachOut(item, slot);

	if (!fill) {
		return (
			<View className="gap-2">
				<AppText color="muted" variant="footnote">
					{COPY.unfilled}
				</AppText>
				<ItemButton
					label={COPY.choose}
					onPress={choose}
					testID={`kit-item-choose-${index}`}
				/>
			</View>
		);
	}
	return (
		<View className="gap-2">
			<AppText testID={`kit-item-person-${index}`} variant="callout">
				{fill.name}
			</AppText>
			<View className="flex-row gap-2">
				{fill.kind === "contact" ? (
					<View className="flex-1">
						<ItemButton
							label={COPY.call}
							onPress={() => actions.reachOut(item, fill, "call")}
							testID={`kit-item-call-${index}`}
						/>
					</View>
				) : null}
				<View className="flex-1">
					<ItemButton
						label={COPY.message}
						onPress={() => actions.reachOut(item, fill, "message")}
						testID={`kit-item-message-${index}`}
					/>
				</View>
			</View>
			<ItemButton
				label={COPY.change}
				onPress={choose}
				quiet
				testID={`kit-item-change-${index}`}
			/>
		</View>
	);
}
