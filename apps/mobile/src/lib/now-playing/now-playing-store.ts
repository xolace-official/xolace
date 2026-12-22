import type { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import { ERROR_CODES } from "@xolace/backend/shared";
import type { FunctionReturnType } from "convex/server";
import { isLiquidGlassAvailable } from "expo-glass-effect";
import type { PostHog } from "posthog-react-native";
import { useSyncExternalStore } from "react";
import type { PlaybackReturn } from "@/lib/audio/use-playback";
import { convexErrorCode } from "@/lib/convex-error-code";
import {
	clearNowPlayingPiece,
	IDLE_PLAYBACK,
	type NowPlayingPiece,
	nowPlayingPiece,
	piecePlayback,
	restorePiece,
	setPiece,
	usePieceLoaded,
} from "@/lib/now-playing/piece-now-playing";
import { armPlayOnLoad, takePlayOnLoad } from "@/lib/now-playing/play-on-load";
import { clearSlept, resetSleepTimer } from "@/lib/now-playing/sleep-timer";

export type BoundTrack = NonNullable<
	FunctionReturnType<typeof api.paths.getBoundAudioTrack>
>;

export type BrowseFrom =
	| "hub-new"
	| "family-list"
	| "topic"
	| "discovery-strip"
	| "twig-more-like-this"
	| "library-hub"
	| "search"
	| "explore-continue"
	| "explore-featured"
	| "explore-hour"
	| "explore-named"
	| "explore-short"
	| "explore-pick"
	// A support kit's track item (#1234).
	| "kit_item";

export interface NowPlaying {
	from?: BrowseFrom;
	preview?: true;
	slug: string;
	stepId?: Id<"path_steps">;
}
type Playback = PlaybackReturn<BoundTrack>;

let current: NowPlaying | null = null;
let playback: Playback | null = null;
let refusedTwig: Id<"path_steps"> | null = null;
let played = false;
let attention = 0;
let attentionPending = false;
interface Return {
	at: number;
	/** The piece that played instead of a track, if one did. */
	piece: NowPlayingPiece | null;
	played: boolean;
	playing: boolean;
	track: NowPlaying | null;
}
let preview: Return | null = null;
let attempt = 0;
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

const getCurrent = () => current;
const getPlayback = () => playback;
const getRefusedTwig = () => refusedTwig;
const getLoaded = () => !!playback?.track;
const getIsPlaying = () => !!playback?.isPlaying;

const IDLE: Playback = IDLE_PLAYBACK;

let playOnLoad: string | null = null;
let startAt: { slug: string; at: number } | null = null;

export function setNowPlaying(
	next: NowPlaying,
	options?: { play?: boolean; at?: number }
) {
	playOnLoad = armPlayOnLoad(playOnLoad, next.slug, options?.play === true);
	if (options?.play === true || options?.at !== undefined) {
		startAt = { at: Math.max(0, options.at ?? 0), slug: next.slug };
	} else if (startAt?.slug !== next.slug) {
		startAt = null;
	}
	if (
		current?.slug === next.slug &&
		current.stepId === next.stepId &&
		current.from === next.from
	) {
		return;
	}
	if (current?.slug !== next.slug) {
		// One thing plays: a track takes over from a piece.
		clearNowPlayingPiece();
		playback = null;
		played = false;
		attentionPending = options?.play !== true;
		clearSlept();
	}
	current = next;
	emit();
}

/**
 * Drops the library track. The sleep timer goes with it unless a piece is
 * what's playing: the timer is the piece's then, and stays.
 */
export function clearNowPlaying() {
	if (!nowPlayingPiece()) {
		resetSleepTimer();
	}
	dropTrack();
}

function dropTrack() {
	playOnLoad = null;
	startAt = null;
	preview = null;
	if (!(current || playback)) {
		return;
	}
	current = null;
	playback = null;
	attentionPending = false;
	emit();
}

/**
 * A piece, theirs or a kit's, takes over from whatever played (#1006), as
 * another track would: the sleep timer carries over, and the mini player
 * nudges once its player closes.
 */
export function playPiece(next: NowPlayingPiece) {
	dropTrack();
	if (setPiece(next)) {
		clearSlept();
		attentionPending = true;
	}
}

export function retryNowPlaying() {
	if (!current) {
		return;
	}
	attempt += 1;
	emit();
}
const getAttempt = () => attempt;
export const useNowPlayingAttempt = () =>
	useSyncExternalStore(subscribe, getAttempt, getAttempt);

export function releaseMiniPlayerAttention() {
	if (!(attentionPending && (current || nowPlayingPiece()))) {
		return;
	}
	attentionPending = false;
	attention += 1;
	emit();
}
const getAttention = () => attention;
export const useMiniPlayerAttention = () =>
	useSyncExternalStore(subscribe, getAttention, getAttention);

export function consumePlayOnLoad(slug: string): {
	asked: boolean;
	at: number;
} {
	const taken = takePlayOnLoad(playOnLoad, slug);
	playOnLoad = taken.pending;
	const at = startAt?.slug === slug ? startAt.at : 0;
	if (startAt?.slug === slug) {
		startAt = null;
	}
	return { asked: taken.asked, at };
}

export function startPreview(slug: string): boolean {
	if (current?.slug === slug) {
		return false;
	}
	if (!(preview && current?.preview)) {
		const piece = nowPlayingPiece();
		const was = piece ? piecePlayback() : playback;
		preview = {
			at: was && !was.didJustFinish ? was.currentTime : 0,
			piece,
			played,
			playing: !!was?.isPlaying,
			track: current,
		};
		if (was?.isPlaying) {
			was.toggle();
		}
	}
	setNowPlaying({ preview: true, slug }, { play: true });
	return true;
}

export function endPreview() {
	const back = preview;
	preview = null;
	if (!(back && current?.preview)) {
		return;
	}
	if (back.piece) {
		// Back to the piece, its sleep timer still running.
		dropTrack();
		restorePiece(back.piece, back.at, back.playing);
		return;
	}
	if (!back.track) {
		clearNowPlaying();
		return;
	}
	setNowPlaying(back.track, { at: back.at, play: back.playing });
	({ played } = back);
	attentionPending = false;
}

export const needsPlus = (error: Error | null) =>
	convexErrorCode(error) === ERROR_CODES.plusRequired;

export function publishPlayback(next: Playback | null) {
	if (
		next &&
		next.error !== playback?.error &&
		needsPlus(next.error) &&
		!next.isPlaying
	) {
		refusedTwig = current?.stepId ?? null;
	}
	playback = next;
	emit();
}

export function togglePlayback(p: Playback, posthog: PostHog) {
	if (!p.isPlaying) {
		clearSlept();
	}
	if (!p.isPlaying && p.track && current?.from && !played) {
		played = true;
		posthog.capture("browse_track_played", {
			family: p.track.family,
			from: current.from,
			slug: current.slug,
		});
	}
	p.toggle();
}

export const nowPlaying = () => current;
export const useNowPlaying = () =>
	useSyncExternalStore(subscribe, getCurrent, getCurrent);
export function useNowPlayingPlayback(slug?: string): Playback {
	const np = useNowPlaying();
	const pb = useSyncExternalStore(subscribe, getPlayback, getPlayback);
	return pb && (slug === undefined || np?.slug === slug) ? pb : IDLE;
}
/**
 * Whether the server refused this twig's track a link: its kindling has ended,
 * and an ended one never comes back. A track that's playing plays on (ADR
 * 0021), so a refusal counts only if nothing was playing when it came.
 */
export function useTwigRefused(stepId: Id<"path_steps"> | undefined): boolean {
	const twig = useSyncExternalStore(subscribe, getRefusedTwig, getRefusedTwig);
	return stepId !== undefined && twig === stepId;
}
const useNowPlayingLoaded = () =>
	useSyncExternalStore(subscribe, getLoaded, getLoaded);
export const useNowPlayingIsPlaying = () =>
	useSyncExternalStore(subscribe, getIsPlaying, getIsPlaying);
export const nowPlayingPlayback = (): Playback => playback ?? IDLE;

const MINI_PLAYER_CLEARANCE = 64;
/** A track or a piece is loaded, so the mini player shows. */
export function useMiniPlayerShown() {
	const track = useNowPlayingLoaded();
	const piece = usePieceLoaded();
	return track || piece;
}
export function useMiniPlayerInset() {
	return useMiniPlayerShown() && !isLiquidGlassAvailable()
		? MINI_PLAYER_CLEARANCE
		: 0;
}
