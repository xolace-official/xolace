import { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import { useConvex, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { router } from "expo-router";
import { usePostHog } from "posthog-react-native";
import { useEffect, useRef, useState } from "react";
import { useListenMarks } from "@/lib/audio/use-listen-marks";
import { usePlayback } from "@/lib/audio/use-playback";
import { LANDING } from "@/lib/landing";
import { originOf, trackFinished, trackPlayed } from "@/lib/piece-analytics";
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
import { usePieceSleep, useSleepCountdown } from "./use-piece-sleep";

/**
 * The full-screen player for one of the maker's pieces (#1006): the piece
 * from `pieces.listen` and its sound from `pieces.playable`, both the maker's
 * only. It plays once the link is in; a retry asks for a new link. Its
 * sleep timer is its own (`usePieceSleep`). Opened from a Kindling twig
 * (`stepId`), playing it to the end tends the twig (#1010).
 */
export function usePiecePlayerData(
	pieceId: Id<"pieces">,
	stepId?: Id<"path_steps">
): {
	player: Player;
	clock: PlayerClock;
} {
	const convex = useConvex();
	const piece = useQuery(api.pieces.pieces.listen, { pieceId });
	const markPlayed = useMutation(api.pieces.notice.markPlayed);
	const [attempt, setAttempt] = useState(0);
	const sleep = usePieceSleep();
	const playback = usePlayback(
		`${pieceId}:${attempt}`,
		// It plays once the link is in: that's a play, so not New any more (#1005).
		() => {
			markPlayed({ pieceId }).catch((e: unknown) => {
				console.error("[piece player] markPlayed failed:", e);
			});
			return convex.query(api.pieces.pieces.playable, { pieceId });
		},
		() => ({
			artist: PLAYER_COPY.piece.lockScreenArtist,
			title: piece?.title ?? PLAYER_COPY.piece.label,
		}),
		sleep.options
	);
	useSleepCountdown(sleep, playback);
	useTendOnFinish(playback, stepId);
	useListenEvents(playback, piece, stepId);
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
			setSleep: sleep.pick,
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
				sleep.wake();
				playback.toggle();
			},
		},
		state: {
			pausedOffline: playback.pausedOffline,
			playing: playback.isPlaying,
			repeat: playback.loop,
			sleep: {
				choice: sleep.timer.choice,
				fading: sleepFading(sleep.timer),
				pill: sleepPill(sleep.timer),
				voice: sleepVoice(sleep.timer),
			},
			slept: sleep.timer.slept,
			status,
			track: piece ? pieceTrack(piece) : null,
			volume: playback.volume,
		},
	};
	return { clock: { duration, position: playback.currentTime }, player };
}

/**
 * The player's plays and finishes (#1011): from Kindling when opened from
 * its twig. `first_play`: the piece was New when the player first had it,
 * before this play marked it played.
 */
function useListenEvents(
	playback: Parameters<typeof useListenMarks>[0],
	piece: FunctionReturnType<typeof api.pieces.pieces.listen> | undefined,
	stepId: Id<"path_steps"> | undefined
) {
	const posthog = usePostHog();
	const wasNew = useRef<boolean | null>(null);
	useEffect(() => {
		if (piece && wasNew.current === null) {
			wasNew.current = piece.isNew;
		}
	}, [piece]);
	const listen = () =>
		piece
			? {
					first_play: wasNew.current === true,
					origin: originOf(piece.origin),
					pieceId: piece._id,
					surface: stepId ? ("kindling" as const) : ("player" as const),
				}
			: null;
	useListenMarks(playback, {
		finished: () => {
			const heard = listen();
			if (heard) {
				trackFinished(posthog, heard);
			}
		},
		played: () => {
			const heard = listen();
			if (heard) {
				trackPlayed(posthog, heard);
			}
		},
	});
}

/**
 * The twig a piece was made for is tended once the piece plays to the end
 * (#1010), whichever of it and the track got there first; once per opening.
 */
function useTendOnFinish(
	playback: { didJustFinish: boolean; laps: number },
	stepId: Id<"path_steps"> | undefined
) {
	const completeStep = useMutation(api.paths.completeStep);
	const tended = useRef(false);
	const armedLaps = useRef(playback.laps);
	useEffect(() => {
		const finished =
			playback.didJustFinish || playback.laps > armedLaps.current;
		if (!finished || tended.current || !stepId) {
			return;
		}
		tended.current = true;
		completeStep({ by: "piece", stepId }).catch((e: unknown) => {
			tended.current = false;
			console.error("[piece player] completeStep failed:", e);
		});
	}, [playback.didJustFinish, playback.laps, stepId, completeStep]);
}
