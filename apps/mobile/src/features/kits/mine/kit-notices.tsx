import type { ReactNode } from "react";
import { View } from "react-native";
import {
	Rows,
	SectionTitle,
	SettingsCard,
} from "@/components/settings-kit/parts";
import {
	CHEVRON_GLYPH,
	S,
	type Tile,
	tileBg,
} from "@/components/settings-kit/settings-layout";
import { TintPress } from "@/components/settings-kit/tint-press";
import { AppText } from "@/components/shared/app-text";
import { Icon, type IconName } from "@/components/shared/icon";
import { useScheme } from "@/design/scheme";
import { cn } from "@/lib/cn";
import { useTokenColors } from "@/lib/use-token-color";
import { ReviewWhy } from "../review-why";
import { YOUR_KITS } from "./copy";
import { useYourKitsScreen } from "./your-kits-data";
import { noticeTone, opensKit } from "./your-kits-model";

const CHEVRON: IconName = { android: "chevron_right", ios: "chevron.right" };
const GOOD: IconName = { android: "check", ios: "checkmark" };
const PLAIN: IconName = { android: "info", ios: "info.circle.fill" };
const NUMBERS: IconName = { android: "bar_chart", ios: "chart.bar.fill" };
const REMIX: IconName = { android: "content_copy", ios: "square.on.square" };
const ROW = "flex-row items-start gap-3 px-4 py-3";

/** One note: a tile that says what kind it is, its words, and a chevron when a tap opens the kit. */
function Notice({
	children,
	icon,
	onPress,
	testID,
	tile,
}: {
	children: ReactNode;
	icon: IconName;
	onPress?: () => void;
	testID?: string;
	tile: Tile;
}) {
	const [accent, foreground, subtle] = useTokenColors([
		"accent",
		"foreground",
		"subtle",
	]);
	const dark = useScheme() === "dark";
	const body = (
		<>
			<View
				className={cn(
					"size-7.5 items-center justify-center rounded-[9px] border-continuous",
					tileBg(tile, dark)
				)}
			>
				<Icon
					color={tile === "accent" ? accent : foreground}
					name={icon}
					size={15}
				/>
			</View>
			<View className="min-h-7.5 flex-1 justify-center gap-0.5">
				{children}
			</View>
			{onPress ? (
				<View className="h-7.5 justify-center">
					<Icon
						color={subtle}
						name={CHEVRON}
						size={CHEVRON_GLYPH}
						weight="semibold"
					/>
				</View>
			) : null}
		</>
	);
	return onPress ? (
		<TintPress className={ROW} onPress={onPress} testID={testID}>
			{body}
		</TintPress>
	) : (
		<View accessible className={ROW} testID={testID}>
			{body}
		</View>
	);
}

/**
 * What happened to kits of theirs since they last looked, as one list: what the
 * team decided and why (#1244), numbers that show for the first time (#1254),
 * and kits others made from theirs, never who (#1196). Each shows until they
 * leave the screen; nothing draws when there's none.
 */
export function KitNotices() {
	const { actions, numbers, remixed, reviewed } = useYourKitsScreen();
	if (reviewed.length + numbers.length + remixed.length === 0) {
		return null;
	}
	return (
		<View>
			<SectionTitle>{YOUR_KITS.news}</SectionTitle>
			<SettingsCard>
				<Rows from={S.lineFromTile}>
					{reviewed.map(
						({ id, item, kind, kitId, kitName, note, reason }, i) => (
							<Notice
								icon={noticeTone({ kind }) === "good" ? GOOD : PLAIN}
								key={id}
								onPress={
									opensKit({ kind }) ? () => actions.openKit(kitId) : undefined
								}
								testID={`your-kits-reviewed-${i}`}
								tile={noticeTone({ kind }) === "good" ? "accent" : "neutral"}
							>
								<AppText variant="callout" weight="medium">
									{YOUR_KITS.reviewed[kind](kitName, item)}
								</AppText>
								<ReviewWhy note={note} reason={reason} />
							</Notice>
						)
					)}
					{numbers.map(({ id, kitId, kitName }, i) => (
						<Notice
							icon={NUMBERS}
							key={id}
							onPress={() => actions.openKit(kitId)}
							testID={`your-kits-numbers-${i}`}
							tile="accent"
						>
							<AppText variant="callout" weight="medium">
								{YOUR_KITS.firstNumbers(kitName)}
							</AppText>
						</Notice>
					))}
					{remixed.map(({ kitName, times }, i) => (
						<Notice
							icon={REMIX}
							key={kitName}
							testID={i === 0 ? "your-kits-remixed" : undefined}
							tile="accent"
						>
							<AppText variant="callout" weight="medium">
								{YOUR_KITS.remixed(kitName, times)}
							</AppText>
						</Notice>
					))}
				</Rows>
			</SettingsCard>
		</View>
	);
}
