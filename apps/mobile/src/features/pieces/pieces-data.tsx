import type { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";
import { createContext, type ReactNode, use } from "react";
import type { Playable } from "@/lib/audio/use-playback";
import type { Quote } from "./pieces-model";
import { usePieces } from "./use-pieces";

/** One of the maker's pieces, as `pieces.mine` sends it. */
export type Piece = FunctionReturnType<typeof api.pieces.pieces.mine>[number];

export type Pieces = {
	state: {
		/** Newest first, one still being made included; undefined while loading. */
		pieces: readonly Piece[] | undefined;
		/** The credit balance; undefined while loading. */
		total: number | undefined;
		sending: boolean;
		/** Why the last tap didn't start a piece. */
		notice: string | null;
		/** The server's price for a length, after it quoted one back. */
		quoted: Quote | null;
	};
	actions: {
		/** Asks for a piece; true when it started. */
		make: (description: string, lengthS: number) => Promise<boolean>;
		clearNotice: () => void;
		openComposer: () => void;
		openCredits: () => void;
		playable: (pieceId: Piece["_id"]) => Promise<Playable | null>;
	};
};

const PiecesContext = createContext<Pieces | null>(null);

export function PiecesProvider({
	value,
	children,
}: {
	value: Pieces;
	children: ReactNode;
}) {
	return <PiecesContext value={value}>{children}</PiecesContext>;
}

export function PiecesData({ children }: { children: ReactNode }) {
	return <PiecesProvider value={usePieces()}>{children}</PiecesProvider>;
}

export function usePiecesScreen(): Pieces {
	const pieces = use(PiecesContext);
	if (!pieces) {
		throw new Error("usePiecesScreen needs a PiecesProvider above it");
	}
	return pieces;
}
