import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import {
	itemKicker,
	KIND_ICON,
	type KitPageItem,
	knownKind,
} from "@/components/support-kit/support-kit-model";
import { useTokenColor } from "@/lib/use-token-color";
import { KIT_PAGE } from "../copy";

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

/** One kit item as a card: what it is, when to use it, its steps and how to tell. */
export function ItemCard({
	item,
	n,
	total,
	width,
}: {
	item: KitPageItem;
	n: number;
	total: number;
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
					<Icon color={ink} name={KIND_ICON[knownKind(item.kind)]} size={15} />
				</View>
				<AppText className="flex-1" color="muted" variant="caption">
					{itemKicker(item, n, total)}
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
			<Field label={KIT_PAGE.item.howToTell}>{item.howToTell}</Field>
			{item.note ? (
				<AppText color="muted" italic variant="callout">
					{`“${item.note}”`}
				</AppText>
			) : null}
		</View>
	);
}
