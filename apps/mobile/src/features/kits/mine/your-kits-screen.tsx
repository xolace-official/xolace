import { Stack } from "expo-router";
import { ActivityIndicator, ScrollView, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { Loading } from "@/components/shared/loading";
import { PressScale } from "@/components/shared/press-scale";
import { useHeaderOptions } from "@/lib/header-options";
import { useTokenColor } from "@/lib/use-token-color";
import { KIT_PAGE, YOUR_KITS } from "../copy";
import { KitRow } from "./kit-row";
import { MakeOfferCard } from "./make-offer-card";
import { useYourKitsScreen } from "./your-kits-data";
import { type MadeRow, madeStateLabel } from "./your-kits-model";

const SEARCH = { android: "search", ios: "magnifyingglass" } as const;

function FindAKit() {
	const { actions } = useYourKitsScreen();
	const ink = useTokenColor("accent-ink");
	return (
		<PressScale
			accessibilityLabel={YOUR_KITS.find}
			accessibilityRole="button"
			className="flex-row items-center gap-3 py-2"
			onPress={actions.findAKit}
			testID="your-kits-find"
		>
			<View className="h-12 w-12 items-center justify-center rounded-xl bg-accent-wash">
				<Icon color={ink} name={SEARCH} size={18} />
			</View>
			<AppText color="accentInk" variant="callout" weight="semibold">
				{YOUR_KITS.find}
			</AppText>
		</PressScale>
	);
}

/** The kits they made, each with where it stands. */
function KitsYouMade({ made }: { made: MadeRow[] }) {
	const { actions } = useYourKitsScreen();
	return made.length > 0 ? (
		<View className="mb-4 gap-2">
			<AppText color="muted" variant="footnote">
				{YOUR_KITS.made}
			</AppText>
			{made.map(({ kit, state }, i) => (
				<KitRow
					key={kit.id}
					kit={kit}
					line={madeStateLabel(state)}
					onPress={() => actions.openKit(kit.id)}
					testID={`your-kits-made-${i}`}
				/>
			))}
		</View>
	) : null;
}

/** "Your kits" under You: the offer, Kits you made, Installed, then "Find a kit". */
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
				<KitsYouMade made={state.made} />
				<AppText color="muted" variant="footnote">
					{YOUR_KITS.installed}
				</AppText>
				{state.installed.length === 0 ? (
					<AppText color="muted" variant="callout">
						{YOUR_KITS.empty}
					</AppText>
				) : (
					state.installed.map(({ installId, kit }, i) => (
						<KitRow
							key={installId}
							kit={kit}
							onPress={() => actions.openKit(kit.id)}
							testID={`your-kits-installed-${i}`}
						/>
					))
				)}
				<FindAKit />
				<AppText className="mt-4" color="subtle" variant="caption">
					{KIT_PAGE.disclaimer}
				</AppText>
			</ScrollView>
		</View>
	);
}
