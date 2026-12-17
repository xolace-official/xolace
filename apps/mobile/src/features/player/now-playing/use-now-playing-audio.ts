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
	useEffect(() => publishPlayback(p));
	useEffect(() => () => publishPlayback(null), []);

	const startAt = useRef<{ at: number; play: boolean } | null>(null);
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs once per loaded track; p and posthog are read as they are then.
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
