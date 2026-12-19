// PROTOTYPE (#1192) B: the shelf lives in Your kits (You), ordered by fit. Throwaway.
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { useTokenColor } from "@/lib/use-token-color";
import { MOMENT, SHELF_NEEDS } from "./shelf-fixtures";
import { KitRowWide, openNeed, useVisibleKits } from "./shelf-parts";
import { useShelf } from "./shelf-store";

/** "For what's coming": the three kits that fit this user best, with why. */
export function ForWhatsComing() {
	const kits = useVisibleKits();
	const { installed } = useShelf();
	const ink = useTokenColor("accent-ink");
	const top = kits
		.filter((k) => !installed.includes(k.id))
		.sort((a, b) => b.fit - a.fit)
		.slice(0, 3);
	return (
		<View className="gap-1 rounded-card bg-accent-wash p-4">
			<View className="flex-row items-center gap-1.5">
				<Icon
					color={ink}
					name={{ android: "event", ios: "calendar" }}
					size={14}
				/>
				<AppText color="accentInk" variant="overline">
					FOR WHAT'S COMING
				</AppText>
			</View>
			<AppText variant="headline">{MOMENT.line}</AppText>
			<AppText color="muted" variant="footnote">
				Only you see why these are here.
			</AppText>
			<View className="mt-1">
				{top.map((k) => (
					<KitRowWide key={k.id} kit={k} why={k.fitWhy} />
				))}
			</View>
		</View>
	);
}

export function NeedGrid() {
	return (
		<View className="gap-3">
			<AppText variant="headline">Browse by what's going on</AppText>
			<View className="flex-row flex-wrap gap-3">
				{SHELF_NEEDS.map((n) => (
					<PressScale
						className="gap-1 rounded-tile bg-surface p-3"
						key={n.need}
						onPress={() => openNeed(n.need)}
						style={{ width: "47.5%" }}
					>
						<AppText variant="callout" weight="semibold">
							{n.need}
						</AppText>
						<AppText color="muted" numberOfLines={2} variant="caption">
							{n.blurb}
						</AppText>
					</PressScale>
				))}
			</View>
		</View>
	);
}

/** The whole shelf, as B: what's coming, then needs. */
export function ShelfB() {
	return (
		<View className="gap-6 px-4 pt-2">
			<ForWhatsComing />
			<NeedGrid />
		</View>
	);
}
