// PROTOTYPE (#1192): the shelf and a need, switched by the pill. Throwaway.
import { Stack, useLocalSearchParams } from "expo-router";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { useHeaderOptions } from "@/lib/header-options";
import { ShelfA } from "./shelf-a";
import { ShelfB } from "./shelf-b";
import { ShelfC } from "./shelf-c";
import { SHELF_NEEDS, type ShelfKit } from "./shelf-fixtures";
import { KitRowWide, SafetyFooter, useVisibleKits } from "./shelf-parts";
import { useShelf } from "./shelf-store";
import { ShelfSwitcher } from "./shelf-switcher";

const TITLE = { A: "Kits", B: "Find a kit", C: "What's going on?" } as const;

function Frame({
	title,
	children,
}: {
	title: string;
	children: React.ReactNode;
}) {
	const header = useHeaderOptions();
	const insets = useSafeAreaInsets();
	return (
		<View className="flex-1 bg-background">
			<Stack.Screen options={{ ...header, headerShown: true, title }} />
			<ScrollView
				contentContainerStyle={{ paddingBottom: insets.bottom + 120 }}
				contentInsetAdjustmentBehavior="automatic"
			>
				{children}
				<View className="px-4 pt-8">
					<SafetyFooter />
				</View>
			</ScrollView>
			<ShelfSwitcher dim="shelf" />
		</View>
	);
}

export function ShelfScreen() {
	const { shelf } = useShelf();
	return (
		<Frame title={TITLE[shelf]}>
			{shelf === "A" ? <ShelfA /> : null}
			{shelf === "B" ? <ShelfB /> : null}
			{shelf === "C" ? <ShelfC /> : null}
		</Frame>
	);
}

const byCurated = (a: ShelfKit, b: ShelfKit) =>
	(a.curated ?? 99) - (b.curated ?? 99);
const byFit = (a: ShelfKit, b: ShelfKit) => b.fit - a.fit;

export function NeedScreen() {
	const { need = "Exams" } = useLocalSearchParams<{ need?: string }>();
	const { shelf } = useShelf();
	const kits = useVisibleKits().filter((k) => k.needs.includes(need));
	const blurb = SHELF_NEEDS.find((n) => n.need === need)?.blurb;
	const pick = shelf === "C" ? [...kits].sort(byCurated)[0] : undefined;
	const rest = pick ? kits.filter((k) => k.id !== pick.id) : kits;
	const ordered = [...rest].sort(shelf === "A" ? byCurated : byFit);
	return (
		<Frame title={need}>
			<View className="gap-5 px-4 pt-2">
				{blurb ? (
					<AppText color="muted" variant="callout">
						{blurb}
					</AppText>
				) : null}
				{pick ? (
					<View className="gap-2">
						<AppText color="accentInk" variant="overline">
							START HERE · PICKED BY XOLACE
						</AppText>
						<View className="rounded-card bg-surface px-3">
							<KitRowWide
								kit={pick}
								why={pick.note ? `“${pick.note}”` : undefined}
							/>
						</View>
					</View>
				) : null}
				<View>
					{pick ? (
						<AppText variant="headline">More, best for you first</AppText>
					) : null}
					{ordered.map((k) => (
						<KitRowWide
							key={k.id}
							kit={k}
							why={shelf === "A" ? undefined : k.fitWhy}
						/>
					))}
				</View>
			</View>
		</Frame>
	);
}
