import type { ComponentType } from "react";
import { ScrollView } from "react-native";
import type { RailCardProps } from "@/components/support-kit/kit-card";
import type { KitCard } from "@/components/support-kit/support-kit-model";
import { rowTile, useScreen } from "@/lib/wide-layout";

const GAP = 12;
const CARD = 148;

/** A rail of support kits, in the order the server gives: the team's. */
export function KitRail({
	Card,
	gutter,
	kits,
	testID,
}: {
	/** How each kit draws and opens: the feature's, since the rail opens nothing. */
	Card: ComponentType<RailCardProps>;
	/** The screen's side padding, so the first card lines up with its heading. */
	gutter: number;
	kits: readonly KitCard[];
	/** Each card's is this and its place: "kits-shelf-0". */
	testID: string;
}) {
	const screen = useScreen();
	const width = rowTile(screen, {
		gap: GAP,
		row: screen.width - gutter * 2,
		size: CARD,
	});
	return (
		<ScrollView
			contentContainerStyle={{ gap: GAP, paddingHorizontal: gutter }}
			decelerationRate="fast"
			horizontal
			showsHorizontalScrollIndicator={false}
			snapToInterval={width + GAP}
		>
			{kits.map((kit, i) => (
				<Card key={kit.id} kit={kit} testID={`${testID}-${i}`} width={width} />
			))}
		</ScrollView>
	);
}
