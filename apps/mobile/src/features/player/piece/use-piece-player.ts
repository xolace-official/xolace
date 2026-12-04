import { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import { useConvex, useQuery } from "convex/react";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { usePlayback } from "@/lib/audio/use-playback";
import { LANDING } from "@/lib/landing";
import { SLEEP_OFF } from "@/lib/now-playing/sleep-timer";
import { PLAYER_COPY } from "../copy";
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

/** A piece has no sleep timer: the player's sleep state rests at off. */
const SLEEP = {
	choice: SLEEP_OFF.choice,
	fading: sleepFading(SLEEP_OFF),
	pill: sleepPill(SLEEP_OFF),
	voice: sleepVoice(SLEEP_OFF),
};

/**
 * The full-screen player for one of the maker's pieces (#1006): the piece
 * from `pieces.listen` and its sound from `pieces.playable`, both the maker's
 * only. It plays once the link is in; a retry asks for a new link.
 */
export function usePiecePlayerData(pieceId: Id<"pieces">): {
	player: Player;
	clock: PlayerClock;
} {
	const convex = useConvex();
	const piece = useQuery(api.pieces.pieces.listen, { pieceId });
	const [attempt, setAttempt] = useState(0);
	const playback = usePlayback(
		`${pieceId}:${attempt}`,
		() => convex.query(api.pieces.pieces.playable, { pieceId }),
		() => ({
			artist: PLAYER_COPY.piece.lockScreenArtist,
			title: piece?.title ?? PLAYER_COPY.piece.label,
		})
	);
	const started = useRef(false);
	useEffect(() => {
		if (playback.track && !started.current) {
			started.current = true;
			playback.toggle();
		}
	}, [playback.track, playback.toggle]);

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
			retry: () => {
				started.current = false;
				setAttempt((a) => a + 1);
			},
			seek,
			setRepeat: playback.setLoop,
			setSleep: () => undefined,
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
			toggle: playback.toggle,
		},
		state: {
			playing: playback.isPlaying,
			repeat: playback.loop,
			sleep: SLEEP,
			slept: false,
			status,
			track: piece ? pieceTrack(piece) : null,
			volume: playback.volume,
		},
	};
	return { clock: { duration, position: playback.currentTime }, player };
}
