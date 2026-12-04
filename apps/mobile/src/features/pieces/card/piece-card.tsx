import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import type { Piece } from "../pieces-data";
import { statusLine } from "../pieces-model";
import { MakingShimmer } from "./making-shimmer";
import { PieceCover } from "./piece-cover";
import { PiecePlayer } from "./piece-player";

const COVER = 56;
const SHIMMER = 20;

/** A piece: the words asked for, cover, title and status, then its player or the wait. */
export function PieceCard({ piece }: { piece: Piece }) {
	const ready = piece.state === "ready";
	return (
		<View className="gap-2.5 py-3" testID={`piece-${piece.state}`}>
			<AppText color="muted" numberOfLines={2} variant="footnote">
				{piece.description}
			</AppText>
			<View className="flex-row items-center gap-3">
				<PieceCover id={piece._id} making={!ready} size={COVER} />
				<View className="flex-1 gap-0.5">
					<AppText
						numberOfLines={1}
						testID="piece-title"
						variant="body"
						weight="semibold"
					>
						{piece.title ?? piece.description}
					</AppText>
					<AppText
						color="subtle"
						testID={ready ? "piece-status-ready" : "piece-status-wait"}
						variant="caption"
					>
						{statusLine(piece)}
					</AppText>
				</View>
			</View>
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
