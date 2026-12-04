import type { FailedPiece, Piece, RefusedPiece } from "../pieces-data";
import { FailedCard } from "./failed-card";
import { PieceCard } from "./piece-card";
import { RefusedCard } from "./refused-card";

/** A piece's card, a failed one's (#998) or a refused one's (#999). */
export function ThreadCard({
	piece,
}: {
	piece: Piece | FailedPiece | RefusedPiece;
}) {
	switch (piece.state) {
		case "failed":
			return <FailedCard piece={piece} />;
		case "refused":
			return <RefusedCard piece={piece} />;
		default:
			return <PieceCard piece={piece} />;
	}
}
