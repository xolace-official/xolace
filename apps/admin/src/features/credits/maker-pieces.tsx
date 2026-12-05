import { Badge } from "@xolace/ui/components/badge";

import {
	formatCredits,
	formatDateTime,
	formatPieceLength,
	formatPlayTime,
} from "./format";
import { ListTable } from "./list-table";
import { Section } from "./section";
import { type MakerPiece, ORIGIN_LABEL } from "./types";

/**
 * A maker's ready pieces on their credits view (#1004), newest first: facts
 * and titles only. Undefined while loading.
 */
export function MakerPieces({
	pieces,
}: {
	pieces: readonly MakerPiece[] | undefined;
}) {
	return (
		<Section title="Pieces">
			<ListTable
				empty={pieces === undefined ? "Reading their pieces…" : "No pieces."}
				head={[
					"Made",
					"Title",
					"Length",
					"Came back",
					"Price",
					"State",
					"From",
					"Model",
				]}
				rows={(pieces ?? []).map((piece) => ({
					cells: [
						formatDateTime(piece.madeAt),
						piece.title ?? <span className="text-ink-muted">Untitled</span>,
						formatPieceLength(piece.lengthS),
						piece.durationMs === null ? "—" : formatPlayTime(piece.durationMs),
						formatCredits(piece.price),
						<Badge key="state" variant="neutral">
							Ready
						</Badge>,
						ORIGIN_LABEL[piece.origin],
						<code key="model">{piece.modelId}</code>,
					],
					key: piece.pieceId,
				}))}
			/>
			<p className="type-small text-ink-muted">
				Facts only: staff can't hear a piece or read its words. For a piece that
				came out broken, grant goodwill credits above.
			</p>
		</Section>
	);
}
