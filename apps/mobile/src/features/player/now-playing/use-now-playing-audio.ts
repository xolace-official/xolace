import type { Id } from "@xolace/backend/dataModel";
import { usePostHog } from "posthog-react-native";
import { useEffect, useRef } from "react";
import {
	consumePlayOnLoad,
	nowPlayingPlayback,
	publishPlayback,
	togglePlayback,
} from "@/lib/now-playing/now-playing-store";
import { sleepGain, useSleepTimerState } from "@/lib/now-playing/sleep-timer";
import { useSleepCountdown } from "./use-sleep-countdown";
import { useTrackPlayback } from "./use-track-playback";

export function useNowPlayingAudio(
	slug: string,
	stepId?: Id<"path_steps">,
	preview = false
) {
	const timer = useSleepTimerState();
	const p = useTrackPlayback(slug, {
		gain: sleepGain(timer),
		preview,
		stepId,
		stopAtEnd: timer.choice === "end",
	});
	const posthog = usePostHog();
	// biome-ignore lint/plugin/no-unreasoned-effect: publishes the playback to the now-playing store each render.
	useEffect(() => publishPlayback(p));
	// biome-ignore lint/plugin/no-unreasoned-effect: clears the published playback (the now-playing store) on unmount.
	useEffect(() => () => publishPlayback(null), []);

	const startAt = useRef<{ at: number; play: boolean } | null>(null);
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs once per loaded track; p and posthog are read as they are then.
	// biome-ignore lint/plugin/no-unreasoned-effect: plays a track (the audio player) once it loads, when it was asked to, or keeps where to resume.
	useEffect(() => {
		if (!p.track) {
			return;
		}
		const { asked, at } = consumePlayOnLoad(slug);
		if (at > 0) {
			startAt.current = { at, play: asked };
			return;
		}
		if (!asked) {
			return;
		}
		togglePlayback(p, posthog);
	}, [p.track, slug]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs once the restored track loads.
	// biome-ignore lint/plugin/no-unreasoned-effect: seeks a restored track (the audio player) to where it was, once loaded.
	useEffect(() => {
		const start = startAt.current;
		if (start === null || !p.isLoaded) {
			return;
		}
		startAt.current = null;
		p.seekTo(start.at)
			.then(() => {
				if (start.play) {
					togglePlayback(nowPlayingPlayback(), posthog);
				}
			})
			.catch((e) => console.error("[useNowPlayingAudio] resume failed:", e));
	}, [p.isLoaded]);

	useSleepCountdown(p, nowPlayingPlayback);
}
