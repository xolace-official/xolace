import type { Id } from "@xolace/backend/dataModel";
import { useSyncExternalStore } from "react";
import type { Playable, PlaybackReturn } from "@/lib/audio/use-playback";

/** An item of a kit they have: whose piece they may play (`pieces.pieces.listen`). */
export interface KitItemRef {
	installId: Id<"kit_installs">;
	itemKey: string;
}

/**
 * A piece as what's playing (#1006), the person's own or one from a kit they
 * have (#1239): its sound lives in a
 * root host, so it plays on after the player closes, in the mini player and
 * on the lock screen, like a library track. Only one of the two plays:
 * `playPiece` and `setNowPlaying` (now-playing-store) each clear the other.
 */
export interface NowPlayingPiece {
	/** The kit item it was opened from (#1239): the kit's piece, perhaps not theirs. */
	kitItem?: KitItemRef;
	pieceId: Id<"pieces">;
	/** The Kindling twig it was opened from (#1010): playing it to the end tends it. */
	stepId?: Id<"path_steps">;
}

export type PiecePlayback = PlaybackReturn<Playable>;

const noop = () => undefined;
const noopAsync = () => Promise.resolve();
/** Nothing loaded: what a player reads while its sound isn't there. */
export const IDLE_PLAYBACK: PlaybackReturn<never> = {
	currentTime: 0,
	didJustFinish: false,
	duration: 0,
	error: null,
	isLoaded: false,
	isPlaying: false,
	laps: 0,
	loop: false,
	pausedOffline: false,
	seekTo: noopAsync,
	setLoop: noop,
	setVolume: noop,
	toggle: noop,
	track: undefined,
	volume: 1,
};

let current: NowPlayingPiece | null = null;
let playback: PiecePlayback | null = null;
let attempt = 0;
let resume: { pieceId: Id<"pieces">; at: number; play: boolean } | null = null;
const listeners = new Set<() => void>();
const emit = () => {
	for (const l of listeners) {
		l();
	}
};

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

/**
 * Makes `next` what's playing. The same piece again keeps its sound (and the
 * twig it was opened from, if this opening has none; the kit item is always this
 * opening's); another piece starts
 * afresh. Returns whether it is a new piece. Call `playPiece` instead, which
 * also clears the library's now playing.
 */
export function setPiece(next: NowPlayingPiece): boolean {
	const same = current?.pieceId === next.pieceId;
	const stepId = next.stepId ?? (same ? current?.stepId : undefined);
	const { kitItem } = next;
	if (
		same &&
		current?.stepId === stepId &&
		current?.kitItem?.installId === kitItem?.installId &&
		current?.kitItem?.itemKey === kitItem?.itemKey
	) {
		return false;
	}
	if (!same) {
		playback = null;
		resume = null;
	}
	current = {
		pieceId: next.pieceId,
		...(stepId && { stepId }),
		...(kitItem && { kitItem }),
	};
	emit();
	return !same;
}

/**
 * Puts a piece back after Hold to hear borrowed the sound: its host loads it
 * again at `at`, playing only if it was (`takePieceResume`).
 */
export function restorePiece(
	piece: NowPlayingPiece,
	at: number,
	play: boolean
) {
	setPiece(piece);
	resume = { at: Math.max(0, at), pieceId: piece.pieceId, play };
}

/** Where a restored piece picks up, once; null for a piece opened to play. */
export function takePieceResume(pieceId: Id<"pieces">) {
	const back = resume?.pieceId === pieceId ? resume : null;
	if (back) {
		resume = null;
	}
	return back && { at: back.at, play: back.play };
}

export function clearNowPlayingPiece() {
	resume = null;
	if (!(current || playback)) {
		return;
	}
	current = null;
	playback = null;
	emit();
}

/** Asks for a fresh link: the host remounts the piece's sound. */
export function retryNowPlayingPiece() {
	if (!current) {
		return;
	}
	attempt += 1;
	emit();
}

export function publishPiecePlayback(next: PiecePlayback | null) {
	playback = next;
	emit();
}

const getCurrent = () => current;
const getPlayback = () => playback;
const getAttempt = () => attempt;
const getLoaded = () => !!playback?.track;

export const nowPlayingPiece = () => current;
export const piecePlayback = (): PiecePlayback => playback ?? IDLE_PLAYBACK;

export const useNowPlayingPiece = () =>
	useSyncExternalStore(subscribe, getCurrent, getCurrent);
export const useNowPlayingPieceAttempt = () =>
	useSyncExternalStore(subscribe, getAttempt, getAttempt);
export const usePieceLoaded = () =>
	useSyncExternalStore(subscribe, getLoaded, getLoaded);

/** The piece's sound, or idle when `pieceId` is given and isn't what's playing. */
export function usePiecePlayback(pieceId?: string): PiecePlayback {
	const np = useNowPlayingPiece();
	const pb = useSyncExternalStore(subscribe, getPlayback, getPlayback);
	return pb && (pieceId === undefined || np?.pieceId === pieceId)
		? pb
		: IDLE_PLAYBACK;
}
