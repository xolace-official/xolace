import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon, type IconName } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { KitCover } from "@/components/support-kit/kit-cover";
import { RemixLine } from "@/components/support-kit/remix-line";
import { remixLine } from "@/components/support-kit/support-kit-model";
import { cn } from "@/lib/cn";
import { useTokenColor } from "@/lib/use-token-color";
import { YOUR_KITS } from "./copy";
import { useYourKitsScreen } from "./your-kits-data";
import { type MadeRow, madeStanding, madeStats } from "./your-kits-model";

const COVER = 60;
const CHEVRON: IconName = { android: "chevron_right", ios: "chevron.right" };

/**
 * A kit they made, as a card: its cover, name and where it stands, then its
 * numbers drawn large once it has any (#1254). A tap opens its page.
 */
export function MadeKitCard({
	index,
	row: { kit, numbers, state },
}: {
	index: number;
	row: MadeRow;
}) {
	const { actions } = useYourKitsScreen();
	const subtle = useTokenColor("subtle");
	const standing = madeStanding({ numbers, state });
	const stats = madeStats({ numbers });
	const onTheShelf = state === "listed";
	return (
		<PressScale
			accessibilityLabel={[
				kit.name,
				standing.state,
				standing.numbers,
				remixLine(kit),
			]
				.filter(Boolean)
				.join(". ")}
			accessibilityRole="button"
			card
			className="gap-4 rounded-card border border-border bg-surface p-4 shadow-card"
			onPress={() => actions.openKit(kit.id)}
			testID={`your-kits-made-${index}`}
		>
			<View className="flex-row items-center gap-3">
				<KitCover coverKey={kit.coverKey} lit size={COVER} />
				<View className="flex-1 items-start gap-1">
					<AppText numberOfLines={2} variant="headline">
						{kit.name}
					</AppText>
					{standing.state ? (
						<View
							className={cn(
								"rounded-full px-2.5 py-1",
								onTheShelf ? "bg-accent-wash" : "bg-surface-secondary"
							)}
						>
							<AppText
								color={onTheShelf ? "accentInk" : "muted"}
								variant="caption"
								weight="semibold"
							>
								{standing.state}
							</AppText>
						</View>
					) : null}
					<RemixLine kit={kit} />
				</View>
				<Icon color={subtle} name={CHEVRON} size={12} weight="semibold" />
			</View>
			{stats.length > 0 ? (
				<View className="gap-2 border-separator border-t pt-3">
					<View className="flex-row">
						{stats.map(({ label, value }, i) => (
							<View
								className={cn(
									"flex-1 gap-0.5",
									i > 0 && "border-separator border-l pl-4"
								)}
								key={label}
							>
								<AppText variant="headlineL">{value}</AppText>
								<AppText color="muted" variant="footnote">
									{label}
								</AppText>
							</View>
						))}
					</View>
					<AppText color="subtle" variant="caption">
						{YOUR_KITS.numbers.asOf}
					</AppText>
				</View>
			) : null}
		</PressScale>
	);
}
