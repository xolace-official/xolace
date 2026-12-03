import { type ReactNode, useState } from "react";
import {
	type FailedPiece,
	type Piece,
	type Pieces,
	PiecesProvider,
} from "../pieces-data";
import type { Quote } from "../pieces-model";
import { DEFAULT_LENGTH_S, type Words } from "../words-model";

const ignore = () => undefined;

/**
 * A pieces screen on fixtures: nothing reaches the backend and nothing
 * plays. The composer's words still type, and a failed card's ✕ and "Use
 * these words" act on the fixture (#998).
 */
export function FixturePieces({
	pieces,
	total = 1200,
	notice = null,
	quoted = null,
	children,
}: {
	pieces: readonly (Piece | FailedPiece)[] | undefined;
	total?: number;
	notice?: string | null;
	quoted?: Quote | null;
	children: ReactNode;
}) {
	const [shown, setShown] = useState(pieces);
	const [words, setWords] = useState<Words>({
		description: "",
		lengthS: DEFAULT_LENGTH_S,
	});
	const dismiss = (id: string) =>
		setShown((all) => all?.filter((p) => p._id !== id));
	const actions: Pieces["actions"] = {
		clearNotice: ignore,
		dismiss,
		make: () => Promise.resolve(false),
		openComposer: ignore,
		openCredits: ignore,
		playable: () => Promise.resolve(null),
		reuse: (piece) => {
			setWords({ description: piece.description, lengthS: piece.lengthS });
			dismiss(piece._id);
		},
		setWords: (next) => setWords((w) => ({ ...w, ...next })),
	};
	return (
		<PiecesProvider
			value={{
				actions,
				state: { notice, pieces: shown, quoted, sending: false, total, words },
			}}
		>
			{children}
		</PiecesProvider>
	);
}
