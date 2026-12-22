import { getClerkInstance } from "@clerk/expo";
import { api } from "@xolace/backend/convex/_generated/api";
import type { Id } from "@xolace/backend/convex/_generated/dataModel";
import { useConvex, useMutation } from "convex/react";
import { useEffect, useEffectEvent, useRef } from "react";
import { usePlusEntitlement } from "@/features/purchases/use-plus-entitlement";
import { type PlaybackReturn, usePlayback } from "@/lib/audio/use-playback";
import { MINUTE_MS, queryNow } from "@/lib/convex/use-query-now";
import type { BoundTrack } from "@/lib/now-playing/now-playing-store";
import { trackStopped } from "@/lib/tool-use/tool-use-store";
import { useMarkToolUsed } from "@/lib/tool-use/use-mark-tool-used";
import { sendListen, startListen, tickListen } from "./listen-tracker";
import { getLockScreenMetadata } from "./lock-screen-metadata";
import {
	flushProgress,
	type ProgressWrite,
	startProgress,
	tickProgress,
} from "./progress-tracker";

const currentAccount = () => getClerkInstance().user?.id;

function sendProgress(
	record: (
		args: { trackId: Id<"audio_tracks"> } & ProgressWrite
	) => Promise<null>,
	trackId: Id<"audio_tracks">,
	at: ProgressWrite
) {
	record({ trackId, ...at }).catch((e) => {
		console.error("[useTrackPlayback] progress failed:", e);
	});
}

export function useTrackPlayback(
	slug: string,
	options: {
		stepId?: Id<"path_steps">;
		gain?: number;
		stopAtEnd?: boolean;
		preview?: boolean;
	} = {}
): PlaybackReturn<BoundTrack> {
	const convex = useConvex();
	const completeStep = useMutation(api.paths.completeStep);
	const recordListen = useMutation(api.audio.listens.recordListen);
	const markToolUsed = useMarkToolUsed();
	const { status: plus } = usePlusEntitlement();
	const markListened = useEffectEvent(() =>
		markToolUsed({ key: slug, kind: "track" }, "track_listened")
	);
	// biome-ignore lint/plugin/no-unreasoned-effect: ends the opened tool's use (the tool-use store) when this track's player closes for good, not on a retry.
	useEffect(() => () => trackStopped(slug), [slug]);
	const recordProgress = useMutation(api.audio.progress.record);
	const p = usePlayback(
		slug,
		() =>
			convex.query(api.paths.getBoundAudioTrack, {
				now: queryNow(MINUTE_MS),
				slug,
				withRefusal: plus === "free",
			}),
		getLockScreenMetadata,
		{ gain: options.gain, stopAtEnd: options.stopAtEnd }
	);
	const completed = useRef(false);
	const armedLaps = useRef(p.laps);

	// biome-ignore lint/correctness/useExhaustiveDependencies: re-arm on identity only, never on the finish itself.
	// biome-ignore lint/plugin/no-unreasoned-effect: re-arms the finish watch on the track (the audio player) for a new track or twig.
	useEffect(() => {
		completed.current = p.didJustFinish;
		armedLaps.current = p.laps;
	}, [slug, options.stepId]);

	// biome-ignore lint/plugin/no-unreasoned-effect: tends the twig on the server (Convex) when the track finishes.
	useEffect(() => {
		const finished = p.didJustFinish || p.laps > armedLaps.current;
		if (!finished || completed.current || !options.stepId) {
			return;
		}
		completed.current = true;
		// The track tended it, not the twig's piece (#1010).
		completeStep({ by: "track", stepId: options.stepId }).catch((e) => {
			completed.current = false;
			console.error("[useTrackPlayback] completeStep failed:", e);
		});
	}, [p.didJustFinish, p.laps, options.stepId, completeStep]);

	const listen = useRef(startListen());
	// biome-ignore lint/plugin/no-unreasoned-effect: logs a listen to the server (Convex) as the track plays.
	useEffect(() => {
		const next = tickListen(listen.current, {
			currentTime: p.currentTime,
			didJustFinish: p.didJustFinish,
			durationSec: p.duration,
			laps: p.laps,
			now: Date.now(),
			playing: p.isPlaying,
		});
		listen.current = next.tracker;
		const trackId = p.track?.trackId;
		const heardBy = currentAccount();
		if (!(next.logNow && trackId && heardBy) || options.preview) {
			return;
		}
		sendListen(
			() => recordListen({ trackId }),
			() => currentAccount() === heardBy
		);
		// Past the listen threshold: the tool that opened this track, if one did, was used.
		markListened();
	}, [
		p.currentTime,
		p.isPlaying,
		p.didJustFinish,
		p.laps,
		p.duration,
		p.track?.trackId,
		recordListen,
		options.preview,
	]);

	const progress = useRef(startProgress());
	const family = p.track?.family;
	const trackId = p.track?.trackId;
	// biome-ignore lint/plugin/no-unreasoned-effect: saves the track's progress to the server (Convex) as it plays.
	useEffect(() => {
		if (!family) {
			return;
		}
		const next = tickProgress(progress.current, {
			currentTime: p.currentTime,
			didJustFinish: p.didJustFinish,
			durationSec: p.duration,
			family,
			now: Date.now(),
			playing: p.isPlaying,
		});
		progress.current = next.tracker;
		if (next.write && trackId && !options.preview) {
			sendProgress(recordProgress, trackId, next.write);
		}
	}, [
		p.currentTime,
		p.isPlaying,
		p.didJustFinish,
		p.duration,
		family,
		trackId,
		recordProgress,
		options.preview,
	]);
	const preview = options.preview === true;
	// biome-ignore lint/plugin/no-unreasoned-effect: saves the last progress to the server (Convex) on unmount.
	useEffect(
		() => () => {
			const at = flushProgress(progress.current, family);
			if (at && trackId && !preview) {
				sendProgress(recordProgress, trackId, at);
			}
		},
		[family, trackId, recordProgress, preview]
	);

	return p;
}
