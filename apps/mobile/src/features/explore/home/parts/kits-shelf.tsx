import { ScrollView } from "react-native";
import { KitCard } from "@/components/support-kit/kit-card";
import type { KitCard as Card } from "@/components/support-kit/support-kit-model";
import { HOME_S } from "@/features/explore/explore-style";
import { useHome } from "@/features/explore/home/home-data";
import { useScreen } from "@/lib/wide-layout";
import { tileArt } from "./home-sizes";

/** Explore's rail of support kits, in the team's order. */
export function KitsShelf({ kits }: { kits: readonly Card[] }) {
	const { actions } = useHome();
	const art = tileArt(useScreen());
	return (
		<ScrollView
			contentContainerStyle={{
				gap: HOME_S.shelfGap,
				paddingHorizontal: HOME_S.gutter,
			}}
			decelerationRate="fast"
			horizontal
			showsHorizontalScrollIndicator={false}
			snapToInterval={art + HOME_S.shelfGap}
		>
			{kits.map((kit, i) => (
				<KitCard
					key={kit.id}
					kit={kit}
					onPress={() => actions.openKit(kit.id)}
					testID={`kits-shelf-${i}`}
					width={art}
				/>
			))}
		</ScrollView>
	);
}
