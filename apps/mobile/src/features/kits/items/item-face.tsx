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

/** What an item's card says, with none of its buttons: also how the shelf consent shows it (#1244). */
export function ItemFace({ item }: { item: KitPageItem }) {
	const ink = useTokenColor("accent-ink");
	return (
		<>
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
		</>
	);
}
