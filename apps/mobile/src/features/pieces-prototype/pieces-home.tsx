// PROTOTYPE (#987): "Your pieces": the list a maker comes back to. Used by the
// Make tab (B), "See all" (A, C) and You's Pieces tab (C). Throwaway.
import { ScrollView, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { useMiniPlayerInset } from "@/lib/now-playing/now-playing-store";
import { clearNotice, useComposerState } from "./composer/store";
import { COPY } from "./fixtures";
import { MakePill, openComposer, PieceRow } from "./parts";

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
	const { pieces, notice } = useComposerState();
	return (
		<View className="gap-2 px-4 pt-2">
			{showMake ? <MakePill className="mb-3" /> : null}
			<AppText color="subtle" variant="footnote" weight="semibold">
				{COPY.onlyYou}
			</AppText>
			{__DEV__ ? (
				<PressScale className="mb-2" onPress={() => openComposer("kindling")}>
					<AppText color="accent" variant="caption" weight="semibold">
						PROTOTYPE: open as if from Kindling's "Make one for this"
					</AppText>
				</PressScale>
			) : null}
			{notice ? (
				<PressScale onPress={clearNotice}>
					<AppText color="dangerInk" variant="footnote" weight="semibold">
						{notice}
					</AppText>
				</PressScale>
			) : null}
			{pieces
				.filter((p) => p.status !== "failed")
				.map((p) => (
					<PieceRow key={p.id} piece={p} />
				))}
		</View>
	);
}
