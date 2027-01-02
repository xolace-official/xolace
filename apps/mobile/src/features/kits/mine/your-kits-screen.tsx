import { Stack } from "expo-router";
import {
	ActivityIndicator,
	ScrollView,
	useWindowDimensions,
	View,
} from "react-native";
import { AppText } from "@/components/shared/app-text";
import { EmptyState } from "@/components/shared/empty-state";
import { Icon, type IconName } from "@/components/shared/icon";
import { Loading } from "@/components/shared/loading";
import { PressScale } from "@/components/shared/press-scale";
import { cn } from "@/lib/cn";
import { useHeaderOptions } from "@/lib/header-options";
import { useTokenColor } from "@/lib/use-token-color";
import { KIT_PAGE } from "../copy";
import { BackOverSheet } from "../top/back-over-sheet";
import { YOUR_KITS } from "./copy";
import { InstalledKitTile } from "./installed-kit-tile";
import { KitNotices } from "./kit-notices";
import { MadeKitCard } from "./made-kit-card";
import { MakeOfferCard } from "./make-offer-card";
import { useYourKitsScreen } from "./your-kits-data";

const PLUS: IconName = { android: "add", ios: "plus" };
const SEARCH: IconName = { android: "search", ios: "magnifyingglass" };
/** The `gutter` space token and `gap-3`, in points, for the grid's tile width. */
const GUTTER = 16;
const GAP = 12;

/** A way on from the lists, as a dashed slot where the next kit would go: "Make a kit", "Find a kit". */
function WayTile({
	icon,
	label,
	onPress,
	testID,
	width,
}: {
	icon: IconName;
	label: string;
	onPress: () => void;
	testID: string;
	/** A tile of the grid; without it, the full row. */
	width?: number;
}) {
	const ink = useTokenColor("accent-ink");
	return (
		<PressScale
			accessibilityLabel={label}
			accessibilityRole="button"
			card
			className={cn(
				"min-h-16 items-center justify-center rounded-card border border-accent-ink/35 border-dashed p-3.5",
				width === undefined ? "flex-row gap-3" : "gap-2"
			)}
			onPress={onPress}
			style={{ width }}
			testID={testID}
		>
			<View className="h-9 w-9 items-center justify-center rounded-full bg-accent-wash">
				<Icon color={ink} name={icon} size={16} />
			</View>
			<AppText color="accentInk" variant="callout" weight="semibold">
				{label}
			</AppText>
		</PressScale>
	);
}

/** The kits they made, a card each with where it stands, and making another (#1239). */
function KitsYouMade() {
	const { actions, state } = useYourKitsScreen();
	if (state.phase !== "ready") {
		return null;
	}
	return (
		<View className="gap-3 px-gutter">
			<AppText variant="headline">{YOUR_KITS.made}</AppText>
			{state.made.map((row, i) => (
				<MadeKitCard index={i} key={row.kit.id} row={row} />
			))}
			<WayTile
				icon={PLUS}
				label={YOUR_KITS.make}
				onPress={actions.makeFromScratch}
				testID="your-kits-make-new"
			/>
		</View>
	);
}

/** The kits they added, two to a row, with the way to the shelf as the grid's last tile. */
function Installed() {
	const { actions, state } = useYourKitsScreen();
	const { width } = useWindowDimensions();
	if (state.phase !== "ready") {
		return null;
	}
	const tile = (width - GUTTER * 2 - GAP) / 2;
	const find = {
		icon: SEARCH,
		label: YOUR_KITS.find,
		onPress: actions.findAKit,
		testID: "your-kits-find",
	};
	return (
		<View className="gap-3 px-gutter">
			<AppText variant="headline">{YOUR_KITS.installed}</AppText>
			{state.installed.length === 0 ? (
				<>
					<EmptyState
						art="basket"
						body={YOUR_KITS.empty.body}
						className="py-3"
						title={YOUR_KITS.empty.title}
					/>
					<WayTile {...find} />
				</>
			) : (
				<View className="flex-row flex-wrap gap-3">
					{state.installed.map((row, i) => (
						<InstalledKitTile
							index={i}
							key={row.installId}
							row={row}
							width={tile}
						/>
					))}
					<WayTile {...find} width={tile} />
				</View>
			)}
			<AppText className="mt-2" color="subtle" variant="caption">
				{KIT_PAGE.disclaimer}
			</AppText>
		</View>
	);
}

/** "Your kits" under You, the offer, what's new on kits of theirs as cards to swipe, Kits you made as cards, then Installed as a grid ending in "Find a kit". */
export function YourKitsScreen() {
	const { state } = useYourKitsScreen();
	const header = (
		<>
			<Stack.Screen
				options={{ ...useHeaderOptions("small"), title: YOUR_KITS.title }}
			/>
			<BackOverSheet />
		</>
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
				<KitsYouMade />
				<Installed />
			</ScrollView>
		</View>
	);
}
