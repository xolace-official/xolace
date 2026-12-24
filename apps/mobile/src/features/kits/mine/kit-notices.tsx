import { type ReactNode, useState } from "react";
import { ScrollView, useWindowDimensions, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon, type IconName } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { cn } from "@/lib/cn";
import { useTokenColors } from "@/lib/use-token-color";
import { Dots } from "../dots";
import { ReviewWhy } from "../review-why";
import { YOUR_KITS } from "./copy";
import { useYourKitsScreen } from "./your-kits-data";
import { noticeTone, opensKit } from "./your-kits-model";

const CHEVRON: IconName = { android: "chevron_right", ios: "chevron.right" };
const GOOD: IconName = { android: "check", ios: "checkmark" };
const PLAIN: IconName = { android: "info", ios: "info.circle.fill" };
const NUMBERS: IconName = { android: "bar_chart", ios: "chart.bar.fill" };
const REMIX: IconName = { android: "content_copy", ios: "square.on.square" };
/** The `gutter` space token and `gap-3`, in points, for the card width and the snap. */
const GUTTER = 16;
const GAP = 12;
/** How much of the next note shows, so the row reads as swipeable. */
const PEEK = 36;
const CARD =
	"gap-3 rounded-card border border-border bg-surface p-4 shadow-card";

/** One note as a card: a disc that says what kind it is, its words, and "Open" when a tap opens the kit. */
function Notice({
	children,
	good = true,
	icon,
	onPress,
	testID,
	width,
}: {
	children: ReactNode;
	/** Takes the accent; a plain one stays quiet. */
	good?: boolean;
	icon: IconName;
	onPress?: () => void;
	testID?: string;
	width: number;
}) {
	const [ink, muted] = useTokenColors(["accent-ink", "muted"]);
	const body = (
		<>
			<View
				className={cn(
					"h-9 w-9 items-center justify-center rounded-full",
					good ? "bg-accent-wash" : "bg-surface-secondary"
				)}
			>
				<Icon color={good ? ink : muted} name={icon} size={16} />
			</View>
			<View className="gap-1">{children}</View>
			{onPress ? (
				<View className="mt-auto flex-row items-center gap-1 pt-1">
					<AppText color="accentInk" variant="footnote" weight="semibold">
						{YOUR_KITS.open}
					</AppText>
					<Icon color={ink} name={CHEVRON} size={10} weight="semibold" />
				</View>
			) : null}
		</>
	);
	return onPress ? (
		<PressScale
			card
			className={CARD}
			onPress={onPress}
			style={{ width }}
			testID={testID}
		>
			{body}
		</PressScale>
	) : (
		<View accessible className={CARD} style={{ width }} testID={testID}>
			{body}
		</View>
	);
}

/**
 * What happened to kits of theirs since they last looked, one card each, swiped
 * sideways: what the team decided and why (#1244), numbers that show for the
 * first time (#1254), and kits others made from theirs, never who (#1196).
 * Each shows until they leave the screen; nothing draws when there's none.
 */
export function KitNotices() {
	const { actions, numbers, remixed, reviewed } = useYourKitsScreen();
	const { width } = useWindowDimensions();
	const [at, setAt] = useState<number>(0);
	const count = reviewed.length + numbers.length + remixed.length;
	if (count === 0) {
		return null;
	}
	const card = width - GUTTER * 2 - (count > 1 ? PEEK : 0);
	return (
		<View className="gap-3">
			<AppText className="px-gutter" variant="headline">
				{YOUR_KITS.news}
			</AppText>
			<ScrollView
				className="overflow-visible"
				contentContainerClassName="gap-3 px-gutter"
				decelerationRate="fast"
				horizontal
				onScroll={({ nativeEvent }) => {
					const next = Math.round(nativeEvent.contentOffset.x / (card + GAP));
					setAt(Math.min(count - 1, Math.max(0, next)));
				}}
				scrollEventThrottle={32}
				showsHorizontalScrollIndicator={false}
				snapToInterval={card + GAP}
			>
				{reviewed.map(({ id, item, kind, kitId, kitName, note, reason }, i) => (
					<Notice
						good={noticeTone({ kind }) === "good"}
						icon={noticeTone({ kind }) === "good" ? GOOD : PLAIN}
						key={id}
						onPress={
							opensKit({ kind }) ? () => actions.openKit(kitId) : undefined
						}
						testID={`your-kits-reviewed-${i}`}
						width={card}
					>
						<AppText variant="callout" weight="semibold">
							{YOUR_KITS.reviewed[kind](kitName, item)}
						</AppText>
						<ReviewWhy note={note} reason={reason} />
					</Notice>
				))}
				{numbers.map(({ id, kitId, kitName }, i) => (
					<Notice
						icon={NUMBERS}
						key={id}
						onPress={() => actions.openKit(kitId)}
						testID={`your-kits-numbers-${i}`}
						width={card}
					>
						<AppText variant="callout" weight="semibold">
							{YOUR_KITS.firstNumbers(kitName)}
						</AppText>
					</Notice>
				))}
				{remixed.map(({ kitName, times }, i) => (
					<Notice
						icon={REMIX}
						key={kitName}
						testID={i === 0 ? "your-kits-remixed" : undefined}
						width={card}
					>
						<AppText variant="callout" weight="semibold">
							{YOUR_KITS.remixed(kitName, times)}
						</AppText>
					</Notice>
				))}
			</ScrollView>
			{count > 1 ? <Dots at={at} count={count} /> : null}
		</View>
	);
}
