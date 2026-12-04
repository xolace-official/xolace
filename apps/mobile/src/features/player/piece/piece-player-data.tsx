import type { Id } from "@xolace/backend/dataModel";
import type { ReactNode } from "react";
import { PlayerProvider } from "../player-data";
import { usePiecePlayerData } from "./use-piece-player";

/** The player's provider, filled with one of the maker's pieces (#1006). */
export function PiecePlayerData({
	pieceId,
	children,
}: {
	pieceId: Id<"pieces">;
	children: ReactNode;
}) {
	const { player, clock } = usePiecePlayerData(pieceId);
	return (
		<PlayerProvider clock={clock} value={player}>
			{children}
		</PlayerProvider>
	);
}
