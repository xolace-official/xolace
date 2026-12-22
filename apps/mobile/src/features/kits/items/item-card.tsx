import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import {
	itemKindLabel,
	KIND_ICON,
	type KitPageItem,
	knownKind,
} from "@/components/support-kit/support-kit-model";
import { useTokenColor } from "@/lib/use-token-color";
import { KIT_PAGE } from "../copy";
import { useKitPageScreen, useReadyKit } from "../kit-page-data";
import { itemOpen } from "../kit-page-model";
import { InstalledItemActions } from "./installed-item-actions";
import { ItemButton } from "./item-button";
import { PlainActions } from "./plain-actions";

function Field({ label, children }: { label: string; children: string }) {
	return (
		<View className="gap-0.5">
			<AppText color="muted" variant="caption">
				{label}
			</AppText>
			<AppText variant="callout">{children}</AppText>
		</View>
	);
}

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
	const ink = useTokenColor("accent-ink");
	return (
		<View
			className="gap-3 rounded-card border border-border bg-surface p-4"
			style={{ width }}
		>
			<View className="flex-row items-center gap-2">
				<View className="h-8 w-8 items-center justify-center rounded-full bg-accent-wash">
					<Icon
						color={ink}
						name={KIND_ICON[item.unavailable ? "plain" : knownKind(item.kind)]}
						size={15}
					/>
				</View>
				<AppText className="flex-1" color="muted" variant="caption">
					{item.unavailable ? KIT_PAGE.item.unavailable : itemKindLabel(item)}
				</AppText>
			</View>
			<AppText variant="headline">{item.name}</AppText>
			<Field label={KIT_PAGE.item.whenToUse}>{item.whenToUse}</Field>
			{item.steps.length > 0 ? (
				<View className="gap-0.5">
					<AppText color="muted" variant="caption">
						{KIT_PAGE.item.steps}
					</AppText>
					{item.steps.map((step, i) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: steps are fixed text in a fixed order.
						<AppText key={i} variant="callout">{`${i + 1}. ${step}`}</AppText>
					))}
				</View>
			) : null}
			{item.howToTell ? (
				<Field label={KIT_PAGE.item.howToTell}>{item.howToTell}</Field>
			) : null}
			{item.note ? (
				<AppText color="muted" italic variant="callout">
					{`“${item.note}”`}
				</AppText>
			) : null}
			<OpenButton index={index} item={item} />
			<PlainActions index={index} item={item} />
			<InstalledItemActions index={index} item={item} />
		</View>
	);
}
