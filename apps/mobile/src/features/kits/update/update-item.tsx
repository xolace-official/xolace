import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { itemKindLabel } from "@/components/support-kit/support-kit-model";
import { cn } from "@/lib/cn";
import { useTokenColor } from "@/lib/use-token-color";
import { KIT_UPDATE } from "./copy";
import { makersLines, type UpdateRow } from "./update-model";

const CHECK = { android: "check", ios: "checkmark" } as const;

/** On an item they edited: the maker's words instead of theirs. */
function MakersCheckbox({
	index,
	on,
	onToggle,
}: {
	index: number;
	on: boolean;
	onToggle: () => void;
}) {
	const ink = useTokenColor("accent-foreground");
	return (
		<PressScale
			accessibilityLabel={KIT_UPDATE.takeMakers}
			accessibilityRole="checkbox"
			accessibilityState={{ checked: on }}
			className="flex-row items-center gap-2 pt-1"
			onPress={onToggle}
			testID={`kit-update-use-makers-${index}`}
		>
			<View
				className={cn(
					"h-6 w-6 items-center justify-center rounded-full border",
					on ? "border-accent bg-accent" : "border-border bg-surface"
				)}
			>
				{on ? <Icon color={ink} name={CHECK} size={11} /> : null}
			</View>
			<AppText color="accentInk" variant="footnote" weight="semibold">
				{KIT_UPDATE.takeMakers}
			</AppText>
		</PressScale>
	);
}

/** One item the update touches: what happens to it, what it is ("5-minute timer"), and the maker's words. */
export function UpdateItem({
	index,
	onToggle,
	row,
	takesMakers,
}: {
	index: number;
	onToggle: () => void;
	row: UpdateRow;
	takesMakers: boolean;
}) {
	const { change, item } = row;
	return (
		<View className="gap-1 rounded-card bg-surface-secondary px-4 py-3">
			<AppText color="muted" variant="caption">
				{change === "changed" || change === "new"
					? `${KIT_UPDATE.item[change]} · ${itemKindLabel(item)}`
					: KIT_UPDATE.item[change]}
			</AppText>
			<AppText variant="callout" weight="semibold">
				{item.name}
			</AppText>
			{change === "dropped"
				? null
				: makersLines(row).map((line, i) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: fixed text in a fixed order.
						<AppText color="muted" key={i} variant="footnote">
							{line}
						</AppText>
					))}
			{change === "edited" ? (
				<MakersCheckbox index={index} on={takesMakers} onToggle={onToggle} />
			) : null}
		</View>
	);
}
