import { Stack } from "expo-router";
import { ActivityIndicator, ScrollView, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon, type IconName } from "@/components/shared/icon";
import { Loading } from "@/components/shared/loading";
import { PressScale } from "@/components/shared/press-scale";
import { useHeaderOptions } from "@/lib/header-options";
import { useTokenColor } from "@/lib/use-token-color";
import { KIT_PAGE } from "../copy";
import { YOUR_KITS } from "./copy";
import { InstalledKitRow } from "./installed-kit-row";
import { KitRow } from "./kit-row";
import { MakeOfferCard } from "./make-offer-card";
import { ReviewNotices } from "./review-notices";
import { useYourKitsScreen } from "./your-kits-data";
import { type MadeRow, madeLine } from "./your-kits-model";

const PLUS = { android: "add", ios: "plus" } as const;
const SEARCH = { android: "search", ios: "magnifyingglass" } as const;

/** A way on from the lists: "Make a kit" and "Find a kit". */
function WayRow({
	icon,
	label,
	onPress,
	testID,
}: {
	icon: IconName;
	label: string;
	onPress: () => void;
	testID: string;
}) {
	const ink = useTokenColor("accent-ink");
	return (
		<PressScale
			accessibilityLabel={label}
			accessibilityRole="button"
			className="flex-row items-center gap-3 py-2"
			onPress={onPress}
			testID={testID}
		>
			<View className="h-12 w-12 items-center justify-center rounded-xl bg-accent-wash">
				<Icon color={ink} name={icon} size={18} />
			</View>
			<AppText color="accentInk" variant="callout" weight="semibold">
				{label}
			</AppText>
		</PressScale>
	);
}

/** The kits they made, each with where it stands, and making another (#1239). */
function KitsYouMade({ made }: { made: MadeRow[] }) {
	const { actions } = useYourKitsScreen();
	return (
		<View className="mb-4 gap-2">
			<AppText color="muted" variant="footnote">
				{YOUR_KITS.made}
			</AppText>
			{made.map(({ kit, numbers, state }, i) => (
				<KitRow
					key={kit.id}
					kit={kit}
					line={madeLine({ numbers, state })}
					onPress={() => actions.openKit(kit.id)}
					testID={`your-kits-made-${i}`}
				/>
			))}
			<WayRow
				icon={PLUS}
				label={YOUR_KITS.make}
				onPress={actions.makeFromScratch}
				testID="your-kits-make-new"
			/>
		</View>
	);
}

/** "Someone made their own kit from Exam night, and it's on the shelf." Never who. */
function RemixNotices() {
	const { remixed } = useYourKitsScreen();
	return remixed.length > 0 ? (
		<View
			className="mb-4 gap-1 rounded-card bg-surface p-4"
			testID="your-kits-remixed"
		>
			{remixed.map(({ kitName, times }) => (
				<AppText color="muted" key={kitName} variant="footnote">
					{YOUR_KITS.remixed(kitName, times)}
				</AppText>
			))}
		</View>
	) : null;
}

/** "You can now see how Exam night is going." A tap opens it. */
function NumbersNotices() {
	const { actions, numbers } = useYourKitsScreen();
	return numbers.map(({ id, kitId, kitName }, i) => (
		<PressScale
			accessibilityRole="button"
			className="mb-2 rounded-card bg-surface p-4"
			key={id}
			onPress={() => actions.openKit(kitId)}
			testID={`your-kits-numbers-${i}`}
		>
			<AppText color="muted" variant="footnote">
				{YOUR_KITS.firstNumbers(kitName)}
			</AppText>
		</PressScale>
	));
}

/** "Your kits" under You: the offer, notes on remixes and first numbers, Kits you made, Installed, then "Find a kit". */
export function YourKitsScreen() {
	const { actions, state } = useYourKitsScreen();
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
				contentContainerClassName="gap-2 px-gutter pt-4 pb-safe-offset-8"
				contentInsetAdjustmentBehavior="automatic"
				testID="your-kits-screen"
			>
				{state.offer ? <MakeOfferCard offer={state.offer} /> : null}
				<ReviewNotices />
				<NumbersNotices />
				<RemixNotices />
				<KitsYouMade made={state.made} />
				<AppText color="muted" variant="footnote">
					{YOUR_KITS.installed}
				</AppText>
				{state.installed.length === 0 ? (
					<AppText color="muted" variant="callout">
						{YOUR_KITS.empty}
					</AppText>
				) : (
					state.installed.map((row, i) => (
						<InstalledKitRow index={i} key={row.installId} row={row} />
					))
				)}
				<WayRow
					icon={SEARCH}
					label={YOUR_KITS.find}
					onPress={actions.findAKit}
					testID="your-kits-find"
				/>
				<AppText className="mt-4" color="subtle" variant="caption">
					{KIT_PAGE.disclaimer}
				</AppText>
			</ScrollView>
		</View>
	);
}
