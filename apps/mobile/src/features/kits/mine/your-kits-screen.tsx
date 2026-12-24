import { Stack } from "expo-router";
import { ActivityIndicator, ScrollView, View } from "react-native";
import {
	Footnote,
	Rows,
	SectionTitle,
	SettingsCard,
} from "@/components/settings-kit/parts";
import { ROW, S } from "@/components/settings-kit/settings-layout";
import { TileRow } from "@/components/settings-kit/tile-row";
import { AppText } from "@/components/shared/app-text";
import type { IconName } from "@/components/shared/icon";
import { Loading } from "@/components/shared/loading";
import { useHeaderOptions } from "@/lib/header-options";
import { KIT_PAGE } from "../copy";
import { YOUR_KITS } from "./copy";
import { InstalledKitRow } from "./installed-kit-row";
import { KIT_LINE_FROM, KitListRow } from "./kit-list-row";
import { KitNotices } from "./kit-notices";
import { MakeOfferCard } from "./make-offer-card";
import { useYourKitsScreen } from "./your-kits-data";
import { type MadeRow, madeStanding } from "./your-kits-model";

const PLUS: IconName = { android: "add", ios: "plus" };
const SEARCH: IconName = { android: "search", ios: "magnifyingglass" };

/** The kits they made, each with where it stands, and making another (#1239). */
function KitsYouMade({ made }: { made: MadeRow[] }) {
	const { actions } = useYourKitsScreen();
	return (
		<View>
			<SectionTitle>{YOUR_KITS.made}</SectionTitle>
			<SettingsCard>
				<Rows from={KIT_LINE_FROM}>
					{made.map(({ kit, numbers, state }, i) => {
						const standing = madeStanding({ numbers, state });
						return (
							<KitListRow
								key={kit.id}
								kit={kit}
								numbers={standing.numbers}
								onPress={() => actions.openKit(kit.id)}
								onTheShelf={state === "listed"}
								standing={standing.state}
								testID={`your-kits-made-${i}`}
							/>
						);
					})}
					<TileRow
						icon={PLUS}
						key="make"
						label={YOUR_KITS.make}
						last
						onPress={actions.makeFromScratch}
						testID="your-kits-make-new"
					/>
				</Rows>
			</SettingsCard>
		</View>
	);
}

/** The kits they added, or a line saying where they'll show, and the way to the shelf. */
function Installed() {
	const { actions, state } = useYourKitsScreen();
	if (state.phase !== "ready") {
		return null;
	}
	return (
		<View>
			<SectionTitle>{YOUR_KITS.installed}</SectionTitle>
			<SettingsCard>
				<Rows from={state.installed.length === 0 ? S.lineFrom : KIT_LINE_FROM}>
					{state.installed.length === 0 ? (
						<View className={ROW} key="empty">
							<AppText color="muted" variant="callout">
								{YOUR_KITS.empty}
							</AppText>
						</View>
					) : (
						state.installed.map((row, i) => (
							<InstalledKitRow index={i} key={row.installId} row={row} />
						))
					)}
					<TileRow
						icon={SEARCH}
						key="find"
						label={YOUR_KITS.find}
						last
						onPress={actions.findAKit}
						testID="your-kits-find"
					/>
				</Rows>
			</SettingsCard>
			<Footnote>{KIT_PAGE.disclaimer}</Footnote>
		</View>
	);
}

/** "Your kits" under You, as grouped lists: the offer, what's new on kits of theirs, Kits you made, then Installed with "Find a kit". */
export function YourKitsScreen() {
	const { state } = useYourKitsScreen();
	const header = (
		<Stack.Screen
			options={{ ...useHeaderOptions("small"), title: YOUR_KITS.title }}
		/>
	);
	if (state.phase !== "ready") {
		return (
			<View className="flex-1 items-center justify-center bg-background px-10">
				{header}
				{state.phase === "loading" ? (
					<Loading>
						<ActivityIndicator accessibilityLabel={YOUR_KITS.loading} />
					</Loading>
				) : (
					<AppText center variant="headline">
						{YOUR_KITS.closed}
					</AppText>
				)}
			</View>
		);
	}
	return (
		<View className="flex-1 bg-background">
			{header}
			<ScrollView
				contentContainerClassName="gap-7 pt-4 pb-safe-offset-8"
				contentInsetAdjustmentBehavior="automatic"
				testID="your-kits-screen"
			>
				{state.offer ? <MakeOfferCard offer={state.offer} /> : null}
				<KitNotices />
				<KitsYouMade made={state.made} />
				<Installed />
			</ScrollView>
		</View>
	);
}
