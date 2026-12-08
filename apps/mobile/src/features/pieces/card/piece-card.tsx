import { useState } from "react";
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { PIECES_COPY as C } from "../copy";
import { PieceMenu } from "../menu/piece-menu";
import { type Piece, usePiecesScreen } from "../pieces-data";
import { MakingShimmer } from "./making-shimmer";
import { PieceHeading } from "./piece-heading";
import { PiecePlayer } from "./piece-player";

const SHIMMER = 20;
/** The ⋯ beside the title: tappable to the card's own measure. */
const MENU = 36;

/**
 * A piece: the words asked for, cover, title and status, with its ⋯ menu
 * once ready (#1007), then its player or the wait. Offline (#1009), a
 * piece on its way says it's still being made, and a play tap says why it
 * can't play yet.
 */
export function PieceCard({ piece }: { piece: Piece }) {
	const ready = piece.state === "ready";
	const offline = usePiecesScreen().state.reach === "offline";
	// A dimmed play was tapped: say why, until it plays again.
	const [toldOffline, setToldOffline] = useState(false);
	let note: string | null = null;
	if (offline && !ready) {
		note = C.offline.making;
	} else if (offline && toldOffline) {
		note = C.offline.play;
	}
	return (
		<View className="gap-2.5 py-3" testID={`piece-${piece.state}`}>
			<AppText color="muted" numberOfLines={2} variant="footnote">
				{piece.description}
			</AppText>
			<View className="flex-row items-center gap-1">
				<View className="flex-1">
					<PieceHeading piece={piece} />
				</View>
				{ready ? <PieceMenu piece={piece} size={MENU} tone="card" /> : null}
			</View>
			<View className="h-11 flex-row items-center gap-3 rounded-full bg-surface px-3">
				{ready ? (
					<PiecePlayer
						offline={offline}
						onOffline={setToldOffline}
						piece={piece}
					/>
				) : (
					<MakingShimmer height={SHIMMER} />
				)}
			</View>
			{note ? (
				<AppText color="subtle" testID="piece-offline-note" variant="caption">
					{note}
				</AppText>
			) : null}
		</View>
	);
}
