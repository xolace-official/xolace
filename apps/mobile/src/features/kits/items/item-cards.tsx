import { useState } from "react";
import { ScrollView, useWindowDimensions, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { cn } from "@/lib/cn";
import { KIT_PAGE } from "../copy";
import { useReadyKit } from "../kit-page-data";
import { ItemCard } from "./item-card";

/** The `gutter` space token, in points, for the card width. */
const GUTTER = 16;
/** `gap-3`, in points, for the snap interval. */
const GAP = 12;
/** How much of the next card shows, so the row reads as swipeable. */
const PEEK = 40;

/** Which card the row rests on: one dot each, the current one drawn long. */
function Dots({ at, count }: { at: number; count: number }) {
	return (
		<View
			accessibilityElementsHidden
			className="flex-row items-center justify-center gap-1.5"
			importantForAccessibility="no-hide-descendants"
		>
			{Array.from({ length: count }, (_, i) => (
				<View
					className={cn(
						"h-1.5 rounded-full",
						i === at ? "w-4 bg-accent-ink" : "w-1.5 bg-border"
					)}
					// biome-ignore lint/suspicious/noArrayIndexKey: one dot per position, nothing else to key on.
					key={i}
				/>
			))}
		</View>
	);
}

/** "What you'll get": the kit's items, one card each, swiped sideways, from `start`. */
export function ItemCards({ start }: { start?: string }) {
	const { kit } = useReadyKit();
	const { width } = useWindowDimensions();
	const card = width - GUTTER - PEEK;
	const first = Math.max(
		0,
		kit.items.findIndex((i) => i.itemKey === start)
	);
	const [at, setAt] = useState<number>(first);
	const last = kit.items.length - 1;
	return (
		<View className="gap-3">
			<View className="gap-0.5 px-gutter">
				<AppText variant="headline">{KIT_PAGE.whatYouGet.title}</AppText>
				<AppText color="muted" variant="footnote">
					{KIT_PAGE.whatYouGet.line}
				</AppText>
			</View>
			<ScrollView
				className="overflow-visible"
				contentContainerClassName="gap-3 px-gutter"
				contentOffset={{ x: first * (card + GAP), y: 0 }}
				decelerationRate="fast"
				horizontal
				onScroll={({ nativeEvent }) => {
					const next = Math.round(nativeEvent.contentOffset.x / (card + GAP));
					setAt(Math.min(last, Math.max(0, next)));
				}}
				scrollEventThrottle={32}
				showsHorizontalScrollIndicator={false}
				snapToInterval={card + GAP}
			>
				{kit.items.map((item, i) => (
					<ItemCard index={i} item={item} key={item.itemKey} width={card} />
				))}
			</ScrollView>
			{last > 0 ? <Dots at={at} count={kit.items.length} /> : null}
		</View>
	);
}
