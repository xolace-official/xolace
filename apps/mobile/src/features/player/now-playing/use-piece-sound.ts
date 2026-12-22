import { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import { useConvex, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { usePostHog } from "posthog-react-native";
import { useEffect, useRef, useState } from "react";
import { useListenMarks } from "@/lib/audio/use-listen-marks";
import { usePlayback } from "@/lib/audio/use-playback";
import { MINUTE_MS, queryNow } from "@/lib/convex/use-query-now";
import {
	clearNowPlayingPiece,
	type KitItemRef,
	piecePlayback,
	publishPiecePlayback,
	takePieceResume,
} from "@/lib/now-playing/piece-now-playing";
import {
	resetSleepTimer,
	sleepGain,
	useSleepTimerState,
} from "@/lib/now-playing/sleep-timer";
import {
	type ListenSurface,
	listenOf,
	trackFinished,
	trackPlayed,
} from "@/lib/piece-analytics";
import { pieceCoverFile } from "@/lib/piece-cover-file";
import { pieceStopped } from "@/lib/tool-use/tool-use-store";
import { useMarkToolUsed } from "@/lib/tool-use/use-mark-tool-used";
import { useTokenColor } from "@/lib/use-token-color";
import { PLAYER_COPY } from "../copy";
import { useListened } from "./use-listened";
import { useSleepCountdown } from "./use-sleep-countdown";

type Listened = FunctionReturnType<typeof api.pieces.pieces.listen>;

/**
 * The sound of the piece that's playing (#1006), run by the now-playing host
 * so it plays on after its player closes: the piece from `pieces.listen`
 * and its sound from `pieces.playable`, both the maker's only. It plays once
 * the link is in, and again on each retry (`attempt`). It runs the shared
 * sleep timer, counts plays and finishes (#1011), and tends the twig it was
 * opened from once it plays to the end (#1010). The lock screen gets the
 * piece's cover, drawn to a file. A piece that's gone (deleted) stops.
 *
 * Opened from a kit item (`kitItem`, #1239) it may be another maker's: the
 * server lets it play while they have the kit, and a listen marks the item's
 * tool used. It sends no piece event then, which would tie the listener to
 * the maker's piece, and isn't a play of the maker's New piece.
 */
export function usePieceSound(
	pieceId: Id<"pieces">,
	attempt: number,
	{ kitItem, stepId }: { kitItem?: KitItemRef; stepId?: Id<"path_steps"> } = {}
) {
	const convex = useConvex();
	const piece = useQuery(api.pieces.pieces.listen, { kitItem, pieceId });
	const markPlayed = useMutation(api.pieces.notice.markPlayed);
	const timer = useSleepTimerState();
	const ink = useTokenColor("piece-cover-ink");
	const p = usePlayback(
		`${pieceId}:${attempt}`,
		// It plays once the link is in: that's a play, so not New any more (#1005).
		() => {
			if (!kitItem) {
				markPlayed({ pieceId }).catch((e: unknown) => {
					console.error("[piece player] markPlayed failed:", e);
				});
			}
			return convex.query(api.pieces.pieces.playable, {
				kitItem,
				now: queryNow(MINUTE_MS),
				pieceId,
			});
		},
		() => ({
			artist: PLAYER_COPY.piece.lockScreenArtist,
			artworkUrl: pieceCoverFile(pieceId, ink),
			title: piece?.title ?? PLAYER_COPY.piece.label,
		}),
		{ gain: sleepGain(timer), stopAtEnd: timer.choice === "end" }
	);
	// biome-ignore lint/plugin/no-unreasoned-effect: publishes the piece's playback to the now-playing store each render.
	useEffect(() => publishPiecePlayback(p));
	// biome-ignore lint/plugin/no-unreasoned-effect: clears the piece's published playback (the now-playing store) on unmount.
	useEffect(() => () => publishPiecePlayback(null), []);
	useSleepCountdown(p, piecePlayback);
	useTendOnFinish(p, stepId);
	useListenEvents(p, kitItem ? undefined : piece, stepId);
	useKitToolUse(p, pieceId);

	// The timer was the piece's: it goes with it, as when it's dismissed.
	// biome-ignore lint/plugin/no-unreasoned-effect: clears the now-playing piece and its sleep timer (their stores) when the piece goes.
	useEffect(() => {
		if (piece === null) {
			clearNowPlayingPiece();
			resetSleepTimer();
		}
	}, [piece]);

	// A piece put back after Hold to hear picks up where it was, playing only
	// if it was; any other opening plays from the top.
	const startedFor = useRef<number | null>(null);
	const resume = useRef<{ at: number; play: boolean } | null>(null);
	// biome-ignore lint/plugin/no-unreasoned-effect: plays the piece (the audio player) once its sound loads, unless it resumes.
	useEffect(() => {
		if (!p.track || startedFor.current === attempt) {
			return;
		}
		startedFor.current = attempt;
		resume.current = takePieceResume(pieceId);
		if (!resume.current) {
			p.toggle();
		}
	}, [p.track, p.toggle, attempt, pieceId]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs once the restored sound loads.
	// biome-ignore lint/plugin/no-unreasoned-effect: seeks a restored piece (the audio player) to where it was, once loaded.
	useEffect(() => {
		const back = resume.current;
		if (!(back && p.isLoaded)) {
			return;
		}
		resume.current = null;
		p.seekTo(back.at)
			.then(() => {
				if (back.play) {
					piecePlayback().toggle();
				}
			})
			.catch((e: unknown) => console.error("[piece player] resume failed:", e));
	}, [p.isLoaded]);
}

/** A kit item's piece listened past the threshold used its tool, like a track. */
function useKitToolUse(
	playback: Parameters<typeof useListened>[0],
	pieceId: Id<"pieces">
) {
	const markToolUsed = useMarkToolUsed();
	useListened(playback, () =>
		markToolUsed({ key: pieceId, kind: "piece" }, "track_listened")
	);
	// biome-ignore lint/plugin/no-unreasoned-effect: ends the opened tool's use (the tool-use store) when this piece's player closes for good, not on a retry.
	useEffect(() => () => pieceStopped(pieceId), [pieceId]);
}

/**
 * The piece's plays and finishes (#1011): from Kindling when opened from
 * its twig. A finish is from where its play started: the sound outlives an
 * opening, so the twig may come or go mid-listen. `first_play`: the piece
 * was New when the player first had it, before this play marked it played.
 */
function useListenEvents(
	playback: Parameters<typeof useListenMarks>[0],
	piece: Listened | undefined,
	stepId: Id<"path_steps"> | undefined
) {
	const posthog = usePostHog();
	const [wasNew, setWasNew] = useState<boolean | null>(null);
	if (piece && wasNew === null) {
		setWasNew(piece.isNew === true);
	}
	const playedOn = useRef<ListenSurface | null>(null);
	const surface = (): ListenSurface => (stepId ? "kindling" : "player");
	const listen = (first: boolean, on: ListenSurface) =>
		piece ? listenOf(piece, on, first && wasNew === true) : null;
	useListenMarks(playback, {
		finished: (first) => {
			const heard = listen(first, playedOn.current ?? surface());
			if (heard) {
				trackFinished(posthog, heard);
			}
		},
		played: (first) => {
			playedOn.current = surface();
			const heard = listen(first, playedOn.current);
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
	// The sound outlives an opening: a finish heard before this twig isn't its.
	// biome-ignore lint/correctness/useExhaustiveDependencies: re-arm on the twig only, never on the finish itself.
	// biome-ignore lint/plugin/no-unreasoned-effect: re-arms the finish watch on the sound (the audio player) for a new twig.
	useEffect(() => {
		tended.current = playback.didJustFinish;
		armedLaps.current = playback.laps;
	}, [stepId]);
	// biome-ignore lint/plugin/no-unreasoned-effect: tends the twig on the server (Convex) when the sound finishes.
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
