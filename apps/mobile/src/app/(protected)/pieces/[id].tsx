import type { Id } from "@xolace/backend/dataModel";
import { useLocalSearchParams } from "expo-router";
import { PieceMenu } from "@/features/pieces/menu/piece-menu";
import {
	type Piece,
	PiecesData,
	usePiecesScreen,
} from "@/features/pieces/pieces-data";
import { PiecePlayerData } from "@/features/player/piece/piece-player-data";
import { PieceScreen } from "@/features/player/piece/piece-screen";
import { P } from "@/features/player/player-metrics";

/** The player with the piece's ⋯ menu (#1007), while it is still there to rename or delete. */
function WithMenu({ pieceId }: { pieceId: Id<"pieces"> }) {
	const { state } = usePiecesScreen();
	const piece = state.pieces?.find(
		(p): p is Piece => p._id === pieceId && p.state === "ready"
	);
	return (
		<PieceScreen
			menu={
				piece ? <PieceMenu piece={piece} size={P.glass} tone="player" /> : null
			}
		/>
	);
}

/**
 * One of the maker's pieces in the full-screen player (#1006), zoomed from
 * its card; from a Kindling twig (`?stepId=`), playing it to the end tends
 * the twig (#1010). From a kit item (`?installId=&itemKey=`, #1239) it's the
 * kit's piece: no ⋯ menu, since it may not be theirs to change.
 */
export default function PieceRoute() {
	const { id, installId, itemKey, stepId } = useLocalSearchParams<{
		id: string;
		installId?: string;
		itemKey?: string;
		stepId?: string;
	}>();
	const pieceId = id as Id<"pieces">;
	if (installId && itemKey) {
		return (
			<PiecePlayerData
				kitItem={{ installId: installId as Id<"kit_installs">, itemKey }}
				pieceId={pieceId}
			>
				<PieceScreen />
			</PiecePlayerData>
		);
	}
	return (
		<PiecePlayerData
			pieceId={pieceId}
			stepId={stepId as Id<"path_steps"> | undefined}
		>
			<PiecesData pieceId={pieceId} place="player">
				<WithMenu pieceId={pieceId} />
			</PiecesData>
		</PiecePlayerData>
	);
}
