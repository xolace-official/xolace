import { ScrollView, useWindowDimensions, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { KIT_PAGE } from "../copy";
import { useReadyKit } from "../kit-page-data";
import { ItemCard } from "./item-card";

/** The `gutter` space token, in points, for the card width. */
const GUTTER = 16;
/** `gap-3`, in points, for the snap interval. */
const GAP = 12;
/** How much of the next card shows, so the row reads as swipeable. */
const PEEK = 40;

/** "What you'll get": the kit's items, one card each, swiped sideways, from `start`. */
export function ItemCards({ start }: { start?: string }) {
	const { kit } = useReadyKit();
	const { width } = useWindowDimensions();
	const card = width - GUTTER - PEEK;
	const first = Math.max(
		0,
		kit.items.findIndex((i) => i.itemKey === start)
	);
	return (
		<View className="gap-3">
			<View className="gap-0.5 px-gutter">
				<AppText variant="headline">{KIT_PAGE.whatYouGet.title}</AppText>
				<AppText color="muted" variant="footnote">
					{KIT_PAGE.whatYouGet.line}
				</AppText>
			</View>
			<ScrollView
				contentContainerClassName="gap-3 px-gutter"
				contentOffset={{ x: first * (card + GAP), y: 0 }}
				decelerationRate="fast"
				horizontal
				showsHorizontalScrollIndicator={false}
				snapToInterval={card + GAP}
			>
				{kit.items.map((item, i) => (
					<ItemCard index={i} item={item} key={item.itemKey} width={card} />
				))}
			</ScrollView>
		</View>
	);
}
