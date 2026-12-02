// PROTOTYPE (#987): "Your pieces": the list a maker comes back to. Used by the
// Make tab (B), "See all" (A, C) and You's Pieces tab (C). Throwaway.
import { ScrollView, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { useMiniPlayerInset } from "@/lib/now-playing/now-playing-store";
import { COPY, PIECES } from "./fixtures";
import { MakePill, PieceRow } from "./parts";

const BOTTOM = 140;

export function PiecesHome({ showMake = true }: { showMake?: boolean }) {
	const tail = useMiniPlayerInset();
	return (
		<ScrollView
			className="flex-1 bg-background"
			contentContainerStyle={{ paddingBottom: BOTTOM + tail }}
			contentInsetAdjustmentBehavior="automatic"
		>
			<PiecesList showMake={showMake} />
		</ScrollView>
	);
}

export function PiecesList({ showMake = true }: { showMake?: boolean }) {
	return (
		<View className="gap-2 px-4 pt-2">
			{showMake ? <MakePill className="mb-3" /> : null}
			<AppText color="subtle" variant="footnote" weight="semibold">
				{COPY.onlyYou}
			</AppText>
			{PIECES.map((p) => (
				<PieceRow key={p.id} piece={p} />
			))}
		</View>
	);
}
