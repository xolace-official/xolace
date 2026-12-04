/**
 * A piece in the full-screen player (#1006): the maker's own, so it says so,
 * with its lyrics as phrase rows when it is sung.
 */
import { coverColors } from "@/lib/piece-cover";
import { PLAYER_COPY } from "../copy";
import { lyricRows, type SungWord } from "../lyrics/lyrics-model";
import type { PlayerStatus, PlayerTrack } from "../player-model";

/** A ready piece, as `pieces.pieces.listen` sends it to its maker. */
export type ListenedPiece = {
	_id: string;
	title: string;
	durationSec: number;
	instrumental: boolean;
	peaks?: readonly number[];
	words?: readonly SungWord[];
};

export function pieceTrack(piece: ListenedPiece): PlayerTrack {
	const rows = piece.instrumental || !piece.words ? [] : lyricRows(piece.words);
	return {
		attribution: PLAYER_COPY.piece.made,
		crisis: false,
		durationSec: piece.durationSec,
		isMusic: true,
		label: PLAYER_COPY.piece.label,
		peaks: piece.peaks?.length ? piece.peaks : null,
		tint: coverColors(piece._id),
		title: piece.title,
		...(rows.length > 0 && { lyrics: rows }),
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
