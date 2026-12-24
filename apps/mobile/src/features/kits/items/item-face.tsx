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

function Label({ children }: { children: string }) {
	return (
		<AppText color="subtle" variant="caption" weight="semibold">
			{children}
		</AppText>
	);
}

function Field({ label, children }: { label: string; children: string }) {
	return (
		<View className="gap-1">
			<Label>{label}</Label>
			<AppText variant="callout">{children}</AppText>
		</View>
	);
}

/** One step: its number in a small disc, so a list of steps reads as a list. */
function Step({ children, n }: { children: string; n: number }) {
	return (
		<View className="flex-row gap-2.5">
			<View className="h-5 w-5 items-center justify-center rounded-full bg-accent-wash">
				<AppText color="accentInk" variant="caption" weight="semibold">
					{n}
				</AppText>
			</View>
			<AppText className="flex-1" variant="callout">
				{children}
			</AppText>
		</View>
	);
}

/** What an item's card says, with none of its buttons: also how the shelf consent shows it (#1244). */
export function ItemFace({ item }: { item: KitPageItem }) {
	const ink = useTokenColor("accent-ink");
	return (
		<>
			<View className="flex-row items-center gap-2.5">
				<View className="h-9 w-9 items-center justify-center rounded-row bg-accent-wash">
					<Icon
						color={ink}
						name={KIND_ICON[item.unavailable ? "plain" : knownKind(item.kind)]}
						size={16}
					/>
				</View>
				<AppText
					className="flex-1"
					color="accentInk"
					variant="footnote"
					weight="semibold"
				>
					{item.unavailable ? KIT_PAGE.item.unavailable : itemKindLabel(item)}
				</AppText>
			</View>
			<AppText variant="headline">{item.name}</AppText>
			<Field label={KIT_PAGE.item.whenToUse}>{item.whenToUse}</Field>
			{item.steps.length > 0 ? (
				<View className="gap-1.5">
					<Label>{KIT_PAGE.item.steps}</Label>
					{item.steps.map((step, i) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: steps are fixed text in a fixed order.
						<Step key={i} n={i + 1}>
							{step}
						</Step>
					))}
				</View>
			) : null}
			{item.howToTell ? (
				<Field label={KIT_PAGE.item.howToTell}>{item.howToTell}</Field>
			) : null}
			{item.note ? (
				<View className="border-accent-wash border-l-2 pl-3">
					<AppText color="muted" italic variant="callout">
						{`“${item.note}”`}
					</AppText>
				</View>
			) : null}
		</>
	);
}
