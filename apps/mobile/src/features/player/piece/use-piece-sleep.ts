import { type Dispatch, useEffect, useRef, useState } from "react";
import type { PlaybackOptions } from "@/lib/audio/use-playback";
import {
	endOfTrack,
	pickSleep,
	SLEEP_OFF,
	type SleepChoice,
	type SleepTimer,
	sleepGain,
	tickSleep,
} from "@/lib/now-playing/sleep-timer";

const TICK_MS = 1000;
const MS_PER_S = 1000;

type Held = {
	/** The timer as last written, read between renders by the countdown. */
	latest: { current: SleepTimer };
	setTimer: Dispatch<SleepTimer>;
};

export type PieceSleep = {
	timer: SleepTimer;
	/** What the piece's sound takes from the timer: its fade and its stop. */
	options: PlaybackOptions;
	pick: (choice: SleepChoice) => void;
	/** Playing again clears "paused by the sleep timer". */
	wake: () => void;
	held: Held;
};

const write = ({ latest, setTimer }: Held, next: SleepTimer) => {
	latest.current = next;
	setTimer(next);
};

const woken = (held: Held) => {
	if (held.latest.current.slept) {
		write(held, { ...held.latest.current, slept: false });
	}
};

/**
 * A piece's own sleep timer: its screen holds it, since the library's timer
 * belongs to what plays there. Closing the piece ends it with the sound.
 */
export function usePieceSleep(): PieceSleep {
	const [timer, setTimer] = useState<SleepTimer>(SLEEP_OFF);
	const latest = useRef<SleepTimer>(SLEEP_OFF);
	const held = { latest, setTimer };
	return {
		held,
		options: { gain: sleepGain(timer), stopAtEnd: timer.choice === "end" },
		pick: (choice) => write(held, pickSleep(choice)),
		timer,
		wake: () => woken(held),
	};
}

/**
 * Runs a piece's sleep timer against its sound, as the library's runs
 * against now playing: it counts down only while the piece plays, pauses it
 * at zero, and ends at the piece's end when set to.
 */
export function useSleepCountdown(
	{ held, timer }: PieceSleep,
	sound: { isPlaying: boolean; didJustFinish: boolean; toggle: () => void }
) {
	const { latest, setTimer } = held;
	const { isPlaying, didJustFinish } = sound;
	const toggle = useRef(sound.toggle);
	useEffect(() => {
		toggle.current = sound.toggle;
	});
	const timed = typeof timer.choice === "number";

	useEffect(() => {
		if (isPlaying) {
			woken({ latest, setTimer });
		}
	}, [isPlaying, latest, setTimer]);

	useEffect(() => {
		if (!(timed && isPlaying)) {
			return;
		}
		let last = Date.now();
		const count = () => {
			const now = Date.now();
			const step = tickSleep(latest.current, (now - last) / MS_PER_S);
			last = now;
			return step;
		};
		const id = setInterval(() => {
			const { next, pause } = count();
			write({ latest, setTimer }, next);
			if (pause) {
				toggle.current();
			}
		}, TICK_MS);
		return () => {
			clearInterval(id);
			const { next, pause } = count();
			if (!pause) {
				write({ latest, setTimer }, next);
			}
		};
	}, [timed, isPlaying, latest, setTimer]);

	useEffect(() => {
		if (didJustFinish) {
			write({ latest, setTimer }, endOfTrack(latest.current));
		}
	}, [didJustFinish, latest, setTimer]);
}
