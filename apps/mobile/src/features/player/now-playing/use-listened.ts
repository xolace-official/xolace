import { useEffect, useEffectEvent, useRef } from "react";
import { startListen, tickListen } from "./listen-tracker";

/** What a listen is counted from: the player's status, each render. */
interface Heard {
	currentTime: number;
	didJustFinish: boolean;
	duration: number;
	isPlaying: boolean;
	laps: number;
}

/** Calls `listened` each time what's playing passes the listen threshold (`tickListen`). */
export function useListened(heard: Heard, listened: () => void) {
	const { currentTime, didJustFinish, duration, isPlaying, laps } = heard;
	const passed = useEffectEvent(listened);
	const tracker = useRef(startListen());
	// biome-ignore lint/plugin/no-unreasoned-effect: counts seconds heard from the native player's status, and reports the listen to the caller.
	useEffect(() => {
		const next = tickListen(tracker.current, {
			currentTime,
			didJustFinish,
			durationSec: duration,
			laps,
			now: Date.now(),
			playing: isPlaying,
		});
		tracker.current = next.tracker;
		if (next.logNow) {
			passed();
		}
	}, [currentTime, didJustFinish, duration, isPlaying, laps]);
}
