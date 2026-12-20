import { ScrollView, useWindowDimensions, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { KIT_PAGE } from "../copy";
import { useReadyKit } from "../kit-page-data";
import { ItemCard } from "./item-card";

const GUTTER = 16;
const GAP = 12;
/** How much of the next card shows, so the row reads as swipeable. */
const PEEK = 40;

/** "What you'll get": the kit's items, one card each, swiped sideways. */
export function ItemCards() {
	const { kit } = useReadyKit();
	const { width } = useWindowDimensions();
	const card = width - GUTTER - PEEK;
	return (
		<View className="gap-3">
			<View className="gap-0.5 px-4">
				<AppText variant="headline">{KIT_PAGE.whatYouGet.title}</AppText>
				<AppText color="muted" variant="footnote">
					{KIT_PAGE.whatYouGet.line}
				</AppText>
			</View>
			<ScrollView
				contentContainerStyle={{ gap: GAP, paddingHorizontal: GUTTER }}
				decelerationRate="fast"
				horizontal
				showsHorizontalScrollIndicator={false}
				snapToInterval={card + GAP}
			>
				{kit.items.map((item, n) => (
					<ItemCard
						item={item}
						key={item.itemKey}
						n={n}
						total={kit.items.length}
						width={card}
					/>
				))}
			</ScrollView>
		</View>
	);
}
