// PROTOTYPE (#1192) kit page 3: page 1's top, page 2's item cards, the maker's note last.
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { KitTop, MakerNote } from "./kit-page-1";
import { ItemCards } from "./kit-page-2";
import type { ShelfKit } from "./shelf-fixtures";

export function KitPage3({ kit }: { kit: ShelfKit }) {
	return (
		<View className="gap-6 pt-2">
			<View className="gap-6 px-4">
				<KitTop kit={kit} />
			</View>
			<View className="gap-3">
				<View className="px-4">
					<AppText variant="headline">{`${kit.items.length} things to try`}</AppText>
					<AppText color="muted" variant="footnote">
						Pick what helps. You don't have to do them all, or in order.
					</AppText>
				</View>
				<ItemCards kit={kit} />
			</View>
			<View className="px-4">
				<MakerNote kit={kit} />
			</View>
		</View>
	);
}
