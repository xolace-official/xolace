import type { FailedPiece, Piece } from "../pieces-data";
import { FailedCard } from "./failed-card";
import { PieceCard } from "./piece-card";

/** A piece's card, or a failed one's (#998). */
export function ThreadCard({ piece }: { piece: Piece | FailedPiece }) {
	return piece.state === "failed" ? (
		<FailedCard piece={piece} />
	) : (
		<PieceCard piece={piece} />
	);
}
