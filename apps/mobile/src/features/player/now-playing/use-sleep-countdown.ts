import { useEffect, useEffectEvent } from "react";
import {
	clearSlept,
	endOfTrack,
	setSleepTimer,
	sleepTimer,
	tickSleep,
	useSleepTimer,
} from "@/lib/now-playing/sleep-timer";

const TICK_MS = 1000;
const MS_PER_S = 1000;

interface Sound {
	didJustFinish: boolean;
	isPlaying: boolean;
}

/**
 * Runs the sleep timer against what's playing, a track or a piece: it
 * counts down only while it plays, pauses it at zero (through `live`, the
 * sound as it is then), and ends at its end when set to. Playing again
 * clears "paused by the sleep timer".
 */
export function useSleepCountdown(
	sound: Sound,
	live: () => { isPlaying: boolean; toggle: () => void }
) {
	const { isPlaying, didJustFinish } = sound;
	const timed = useSleepTimer((t) => typeof t.choice === "number");
	const liveNow = useEffectEvent(() => live());

	// biome-ignore lint/plugin/no-unreasoned-effect: clears 'paused by the sleep timer' (its store) once it plays again.
	useEffect(() => {
		if (isPlaying) {
			clearSlept();
		}
	}, [isPlaying]);

	// biome-ignore lint/plugin/no-unreasoned-effect: counts the sleep timer (its store) down while it plays, and pauses the sound at zero.
	useEffect(() => {
		if (!(timed && isPlaying)) {
			return;
		}
		let last = Date.now();
		const count = () => {
			const now = Date.now();
			const step = tickSleep(sleepTimer(), (now - last) / MS_PER_S);
			last = now;
			return step;
		};
		const id = setInterval(() => {
			const { next, pause } = count();
			setSleepTimer(next);
			const now = liveNow();
			if (pause && now.isPlaying) {
				now.toggle();
			}
		}, TICK_MS);
		return () => {
			clearInterval(id);
			const { next, pause } = count();
			if (!pause) {
				setSleepTimer(next);
			}
		};
	}, [timed, isPlaying]);

	// biome-ignore lint/plugin/no-unreasoned-effect: ends the sleep timer (its store) at the end of the track when it finishes.
	useEffect(() => {
		if (didJustFinish) {
			setSleepTimer(endOfTrack(sleepTimer()));
		}
	}, [didJustFinish]);
}
