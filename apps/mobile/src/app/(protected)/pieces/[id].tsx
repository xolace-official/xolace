import type { Id } from "@xolace/backend/dataModel";
import { useLocalSearchParams } from "expo-router";
import { PiecePlayerData } from "@/features/player/piece/piece-player-data";
import { PieceScreen } from "@/features/player/piece/piece-screen";

/** One of the maker's pieces in the full-screen player (#1006), zoomed from its card. */
export default function PieceRoute() {
	const { id } = useLocalSearchParams<{ id: string }>();
	return (
		<PiecePlayerData pieceId={id as Id<"pieces">}>
			<PieceScreen />
		</PiecePlayerData>
	);
}
