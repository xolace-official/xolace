import type { ReactNode } from "react";
import { type Piece, type Pieces, PiecesProvider } from "../pieces-data";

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
	children,
}: {
	pieces: readonly Piece[] | undefined;
	total?: number;
	notice?: string | null;
	children: ReactNode;
}) {
	return (
		<PiecesProvider
			value={{
				actions: ACTIONS,
				state: { notice, pieces, sending: false, total },
			}}
		>
			{children}
		</PiecesProvider>
	);
}
