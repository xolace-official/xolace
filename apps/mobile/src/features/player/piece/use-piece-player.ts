import { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import { useQuery } from "convex/react";
import { router } from "expo-router";
import { useEffect, useRef } from "react";
import { LANDING } from "@/lib/landing";
import {
	playPiece,
	releaseMiniPlayerAttention,
} from "@/lib/now-playing/now-playing-store";
import {
	type KitItemRef,
	retryNowPlayingPiece,
	usePiecePlayback,
} from "@/lib/now-playing/piece-now-playing";
import {
	clearSlept,
	pickSleep,
	setSleepTimer,
	useSleepTimer,
} from "@/lib/now-playing/sleep-timer";
import type { Player, PlayerClock } from "../player-data";
import {
	type Seek,
	settledPosition,
	skipTarget,
	sleepFading,
	sleepPill,
	sleepVoice,
} from "../player-model";
import { pieceStatus, pieceTrack } from "./piece-model";

/**
 * The full-screen player for one of the maker's pieces (#1006). Opening it
 * makes the piece what's playing; its sound runs in the now-playing host
 * (`usePieceSound`), so closing the player leaves it playing in the mini
 * player and on the lock screen, like a library track. Opened from a
 * Kindling twig (`stepId`), playing it to the end tends the twig (#1010);
 * from a kit item (`kitItem`, #1239), it plays while they have the kit.
 */
export function usePiecePlayerData(
	pieceId: Id<"pieces">,
	{ kitItem, stepId }: { kitItem?: KitItemRef; stepId?: Id<"path_steps"> } = {}
): {
	player: Player;
	clock: PlayerClock;
} {
	const piece = useQuery(api.pieces.pieces.listen, { kitItem, pieceId });
	const { installId, itemKey } = kitItem ?? {};
	// biome-ignore lint/plugin/no-unreasoned-effect: opens the piece in the now-playing store.
	useEffect(() => {
		playPiece({
			...(installId && itemKey && { kitItem: { installId, itemKey } }),
			pieceId,
			stepId,
		});
	}, [installId, itemKey, pieceId, stepId]);
	// biome-ignore lint/plugin/no-unreasoned-effect: releases the mini player's attention (its store) on unmount.
	useEffect(() => releaseMiniPlayerAttention, []);

	const playback = usePiecePlayback(pieceId);
	const choice = useSleepTimer((t) => t.choice);
	const pill = useSleepTimer(sleepPill);
	const fading = useSleepTimer(sleepFading);
	const voice = useSleepTimer(sleepVoice);
	const slept = useSleepTimer((t) => t.slept);

	const lastSeek = useRef<Seek | null>(null);
	const seek = (seconds: number) => {
		lastSeek.current = { at: Date.now(), to: seconds };
		playback
			.seekTo(seconds)
			.catch((e) => console.error("[piece player] seek:", e));
	};
	const status = pieceStatus({
		error: !!playback.error,
		link: playback.track,
		piece,
	});
	const duration = playback.duration || piece?.durationSec || 0;

	const player: Player = {
		actions: {
			close: () =>
				router.canGoBack() ? router.back() : router.dismissTo(LANDING),
			openCrisisHelp: () => router.push("/crisis-resources"),
			retry: retryNowPlayingPiece,
			seek,
			setRepeat: playback.setLoop,
			setSleep: (c) => setSleepTimer(pickSleep(c)),
			settled: (position) =>
				settledPosition(position, lastSeek.current, Date.now()),
			setVolume: playback.setVolume,
			skip: (by) => {
				const from = settledPosition(
					playback.currentTime,
					lastSeek.current,
					Date.now()
				);
				seek(skipTarget(from, by, duration));
			},
			toggle: () => {
				if (!playback.isPlaying) {
					clearSlept();
				}
				playback.toggle();
			},
		},
		state: {
			pausedOffline: playback.pausedOffline,
			playing: playback.isPlaying,
			repeat: playback.loop,
			sleep: { choice, fading, pill, voice },
			slept,
			status,
			track: piece ? pieceTrack(piece, kitItem !== undefined) : null,
			volume: playback.volume,
		},
	};
	return { clock: { duration, position: playback.currentTime }, player };
}
