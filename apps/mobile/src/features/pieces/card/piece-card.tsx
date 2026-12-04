import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import type { Piece } from "../pieces-data";
import { MakingShimmer } from "./making-shimmer";
import { PieceHeading } from "./piece-heading";
import { PiecePlayer } from "./piece-player";

const SHIMMER = 20;

/** A piece: the words asked for, cover, title and status, then its player or the wait. */
export function PieceCard({ piece }: { piece: Piece }) {
	const ready = piece.state === "ready";
	return (
		<View className="gap-2.5 py-3" testID={`piece-${piece.state}`}>
			<AppText color="muted" numberOfLines={2} variant="footnote">
				{piece.description}
			</AppText>
			<PieceHeading piece={piece} />
			<View className="h-11 flex-row items-center gap-3 rounded-full bg-surface px-3">
				{ready ? (
					<PiecePlayer piece={piece} />
				) : (
					<MakingShimmer height={SHIMMER} />
				)}
			</View>
		</View>
	);
}
