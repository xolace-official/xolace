import type { ReactNode } from "react";
import { type Piece, type Pieces, PiecesProvider } from "../pieces-data";
import type { Quote } from "../pieces-model";

const ignore = () => undefined;
const ACTIONS: Pieces["actions"] = {
	clearNotice: ignore,
	make: () => Promise.resolve(false),
	openComposer: ignore,
	openCredits: ignore,
	playable: () => Promise.resolve(null),
};

/** A pieces screen on fixtures: taps reach nothing, and nothing plays. */
export function FixturePieces({
	pieces,
	total = 1200,
	notice = null,
	quoted = null,
	children,
}: {
	pieces: readonly Piece[] | undefined;
	total?: number;
	notice?: string | null;
	quoted?: Quote | null;
	children: ReactNode;
}) {
	return (
		<PiecesProvider
			value={{
				actions: ACTIONS,
				state: { notice, pieces, quoted, sending: false, total },
			}}
		>
			{children}
		</PiecesProvider>
	);
}
