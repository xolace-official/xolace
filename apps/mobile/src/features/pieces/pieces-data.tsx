import type { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";
import { createContext, type ReactNode, use } from "react";
import type { Playable } from "@/lib/audio/use-playback";
import type { Quote } from "./pieces-model";
import { usePieces } from "./use-pieces";
import type { Words } from "./words-model";

/** One of the maker's pieces on its way or ready, as `pieces.mine` sends it. */
export type Piece = FunctionReturnType<typeof api.pieces.pieces.mine>[number];

/** A card in the composer's thread (`pieces.thread`): a piece, or a failed one's card. */
type ThreadItem = FunctionReturnType<typeof api.pieces.pieces.thread>[number];

/** A failed piece's card (#998): its words and the credits given back. */
export type FailedPiece = Extract<ThreadItem, { state: "failed" }>;

export type Pieces = {
	state: {
		/**
		 * Newest first, one still being made included; undefined while
		 * loading. The composer's thread also has failed cards (#998).
		 */
		pieces: readonly (Piece | FailedPiece)[] | undefined;
		/** What the composer holds, until a piece starts. */
		words: Words;
		/** The credit balance; undefined while loading. */
		total: number | undefined;
		sending: boolean;
		/** Why the last tap didn't start a piece. */
		notice: string | null;
		/** The server's price for a length, after it quoted one back. */
		quoted: Quote | null;
	};
	actions: {
		/** Asks for a piece from the composer's words; true when it started. */
		make: () => Promise<boolean>;
		setWords: (words: Partial<Words>) => void;
		/**
		 * "Use these words" (#998): the failed card's words back in the
		 * composer, asking first if it holds others, then the card goes.
		 */
		reuse: (piece: FailedPiece) => void;
		/** ✕ on a failed card (#998). */
		dismiss: (pieceId: FailedPiece["_id"]) => void;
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

/** The pieces' provider: `thread` for the composer, with failed cards; else "Your pieces". */
export function PiecesData({
	thread = false,
	children,
}: {
	thread?: boolean;
	children: ReactNode;
}) {
	return (
		<PiecesProvider value={usePieces({ thread })}>{children}</PiecesProvider>
	);
}

export function usePiecesScreen(): Pieces {
	const pieces = use(PiecesContext);
	if (!pieces) {
		throw new Error("usePiecesScreen needs a PiecesProvider above it");
	}
	return pieces;
}
