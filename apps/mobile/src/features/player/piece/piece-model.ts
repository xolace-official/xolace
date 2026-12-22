/**
 * A piece in the full-screen player (#1006): the maker's own, so it says so,
 * or a kit's (#1239), with its lyrics as phrase rows when it is sung.
 */
import { coverColors } from "@/lib/piece-cover";
import { PLAYER_COPY } from "../copy";
import type { SungWord } from "../lyrics/lyrics-model";
import type { PlayerStatus, PlayerTrack } from "../player-model";

/** A ready piece, as `pieces.pieces.listen` sends it to its maker, or whoever has a kit it's in. */
export interface ListenedPiece {
	_id: string;
	durationSec: number;
	instrumental: boolean;
	peaks?: readonly number[];
	title: string;
	words?: readonly SungWord[];
}

export function pieceTrack(piece: ListenedPiece, fromKit = false): PlayerTrack {
	const { label, made } = fromKit ? PLAYER_COPY.kitPiece : PLAYER_COPY.piece;
	const words = piece.instrumental ? undefined : piece.words;
	return {
		attribution: made,
		crisis: false,
		durationSec: piece.durationSec,
		isMusic: true,
		label,
		peaks: piece.peaks?.length ? piece.peaks : null,
		tint: coverColors(piece._id),
		title: piece.title,
		...(words?.some((w) => w.word.trim()) && { lyrics: words }),
	};
}

/**
 * Where the player stands: the piece (undefined while loading, null when it
 * isn't the maker's or isn't ready) and its link (likewise).
 */
export function pieceStatus(input: {
	piece: ListenedPiece | null | undefined;
	link: unknown;
	error: boolean;
}): Exclude<PlayerStatus, "gated"> {
	if (input.piece === null || input.link === null) {
		return "gone";
	}
	if (input.error) {
		return "error";
	}
	return input.piece === undefined || input.link === undefined
		? "loading"
		: "ready";
}
