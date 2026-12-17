import type { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import type { FunctionReturnType } from "convex/server";
import { createContext, type ReactNode, use } from "react";
import type { Playable } from "@/lib/audio/use-playback";
import type { Reach } from "@/lib/connection/connection-model";
import type { DraftChoice } from "./draft-model";
import type { MenuPlace } from "./menu/use-piece-menu";
import type { Quote } from "./pieces-model";
import { usePieces } from "./use-pieces";
import type { CardWords, Words } from "./words-model";

/** One of the maker's pieces on its way or ready, as `pieces.minePage` sends it. */
export type Piece = FunctionReturnType<
	typeof api.pieces.pieces.minePage
>["page"][number];

/** A card in the composer's thread (`pieces.thread`): a piece, or a failed one's card. */
type ThreadItem = FunctionReturnType<typeof api.pieces.pieces.thread>[number];

/** A failed piece's card (#998): its words and the credits given back. */
export type FailedPiece = Extract<ThreadItem, { state: "failed" }>;

/** A piece ElevenLabs turned away (#999): its words and why, nothing held. */
export type RefusedPiece = Extract<ThreadItem, { state: "refused" }>;

/** A card the maker can clear: failed (#998) or refused (#999). */
type ClearedPiece = FailedPiece | RefusedPiece;

export interface Pieces {
	actions: {
		/** Asks for a piece from the composer's words; true when it started. */
		make: () => Promise<boolean>;
		/** A length set here counts as the maker's pick (#1000). */
		setWords: (words: Partial<Omit<Words, "lyricsOn" | "sections">>) => void;
		/** The Lyrics chip (#1000): the length follows it until the maker picks one. */
		toggleLyrics: (on: boolean) => void;
		/**
		 * Draft for me (#1000): `choice` when the chip's menu names it
		 * (`draftChoices`: lyrics into an empty lyrics field, new lyrics or
		 * the written ones finished, a polished description); otherwise
		 * lyrics with Lyrics on (and the description with them, when there's
		 * none yet), else the description.
		 */
		draft: (choice?: DraftChoice) => Promise<void>;
		/**
		 * "Use these words" (#998), Use this or Edit mine (#999): words,
		 * lyrics (#1000) and the plan (#1001), back in the composer, asking first if it holds
		 * others, then the card goes.
		 */
		reuse: (pieceId: ClearedPiece["_id"], words: CardWords) => void;
		/** ✕ on a failed or refused card. */
		dismiss: (pieceId: ClearedPiece["_id"]) => void;
		clearNotice: () => void;
		/** "Not right now" on the care sheet: back to the composer, words kept. */
		closeCare: () => void;
		openComposer: () => void;
		/** The end of "Your pieces" is near: the next older pieces. */
		loadMore: () => void;
		/** The short line's shorter length (#1002): picked by the maker, never for them. */
		pickShorter: (lengthS: number) => void;
		/** The Sections chip (#1001): the sheet over the composer. */
		openSections: () => void;
		openCredits: () => void;
		/**
		 * The ⋯ menu's Make again (#1007): what the maker asked for, back in
		 * the composer as a new piece, asking first if it holds other words.
		 */
		makeAgain: (piece: Piece) => void;
		/** Rename (#1007): up to `PIECE_TITLE_MAX_CHARS`, shown at once. */
		rename: (pieceId: Piece["_id"], title: string) => void;
		/** Delete (#1007), after asking: the piece and its audio go, no credits back. */
		remove: (pieceId: Piece["_id"]) => void;
		playable: (pieceId: Piece["_id"]) => Promise<Playable | null>;
		/**
		 * A card's play started, or played to the end (#1011). `firstPlay`:
		 * the piece was New when this card's player started.
		 */
		listened: (
			heard: "played" | "finished",
			piece: Piece,
			firstPlay: boolean
		) => void;
	};
	state: {
		/**
		 * Newest first, one still being made included; undefined while
		 * loading. "Your pieces" holds what has loaded so far; the composer's
		 * thread also has failed (#998) and refused (#999) cards; the player
		 * has only its own piece.
		 */
		pieces: readonly (Piece | ClearedPiece)[] | undefined;
		/** "Your pieces" has older pieces it hasn't asked for yet. */
		canLoadMore: boolean;
		/** Older pieces are on their way. */
		loadingMore: boolean;
		/** What the composer holds, until a piece starts. */
		words: Words;
		/** The credit balance; undefined while loading. */
		total: number | undefined;
		sending: boolean;
		/** Draft for me is on its way (#1000): the fields wait for it. */
		drafting: boolean;
		/**
		 * What's on its way is lyrics (with a description, if there was none),
		 * not a description polished.
		 */
		draftingLyrics: boolean;
		/** Why the last tap didn't start a piece, or didn't draft. */
		notice: string | null;
		/** The words read as a crisis: the care sheet is open (#999). */
		care: boolean;
		/** The server's price for a length, after it quoted one back. */
		quoted: Quote | null;
		/**
		 * Staff paused Make, by the switch or the monthly ceiling (#1003);
		 * undefined while loading or outside the composer.
		 */
		paused: boolean | undefined;
		/**
		 * Whether Xolace can be reached (#1009). Without it, generate,
		 * drafting, Rename and Delete wait, and play buttons dim offline.
		 */
		reach: Reach;
	};
}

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

/**
 * The pieces' provider, for where it sits: "Your pieces" (the default), the
 * composer's thread (with failed cards), or the full-screen player's ⋯ menu
 * for the piece it plays (`pieceId`).
 */
export function PiecesData({
	place = "list",
	pieceId,
	children,
}: {
	place?: MenuPlace;
	pieceId?: Id<"pieces">;
	children: ReactNode;
}) {
	return (
		<PiecesProvider value={usePieces({ pieceId, place })}>
			{children}
		</PiecesProvider>
	);
}

export function usePiecesScreen(): Pieces {
	const pieces = use(PiecesContext);
	if (!pieces) {
		throw new Error("usePiecesScreen needs a PiecesProvider above it");
	}
	return pieces;
}
