import type { Id } from "@xolace/backend/dataModel";
import type { ReactNode } from "react";
import type { KitItemRef } from "@/lib/now-playing/piece-now-playing";
import { PlayerProvider } from "../player-data";
import { usePiecePlayerData } from "./use-piece-player";

/** The player's provider, filled with one of the maker's pieces (#1006), or a kit's (#1239). */
export function PiecePlayerData({
	kitItem,
	pieceId,
	stepId,
	children,
}: {
	/** The kit item it was opened from (#1239). */
	kitItem?: KitItemRef;
	pieceId: Id<"pieces">;
	/** The Kindling twig it was opened from (#1010): playing it to the end tends it. */
	stepId?: Id<"path_steps">;
	children: ReactNode;
}) {
	const { player, clock } = usePiecePlayerData(pieceId, {
		kitItem,
		stepId,
	});
	return (
		<PlayerProvider clock={clock} value={player}>
			{children}
		</PlayerProvider>
	);
}
