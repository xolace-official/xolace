import { useEffect, useEffectEvent, useRef } from "react";

/** What a player says about how far a play got. */
interface Heard {
	didJustFinish: boolean;
	isPlaying: boolean;
	laps: number;
}

/**
 * A piece's plays and finishes (#1011), from a player's status: `played`
 * once per start, not per pause and resume, and again only after it played
 * to the end; `finished` each time it plays to the end, looping included.
 * A loop never stops playing, so a lap that ends still playing counts the
 * next lap's start then. Each gets `first`: whether it's this player's first play, so a replay of
 * a piece that was New isn't a first play again. Draws and sends nothing
 * itself: the caller's data hook tracks them.
 */
export function useListenMarks(
	heard: Heard,
	marks: {
		played: (first: boolean) => void;
		finished: (first: boolean) => void;
	}
) {
	// The latest callbacks, so a new render's don't count as a new play.
	const played = useEffectEvent((first: boolean) => marks.played(first));
	const finished = useEffectEvent((first: boolean) => marks.finished(first));
	const armed = useRef(true);
	const plays = useRef(0);
	const lastLaps = useRef(heard.laps);
	const { isPlaying, didJustFinish, laps } = heard;
	// Read by the lap effect without re-running it when playing changes.
	const playing = useRef(isPlaying);

	// biome-ignore lint/plugin/no-unreasoned-effect: counts a play each time the native player starts, and reports it to the caller's tracking (PostHog).
	useEffect(() => {
		playing.current = isPlaying;
		if (isPlaying && armed.current) {
			armed.current = false;
			plays.current += 1;
			played(plays.current === 1);
		}
	}, [isPlaying]);

	// biome-ignore lint/plugin/no-unreasoned-effect: reports a finish each time the native player ends or loops, to the caller's tracking (PostHog).
	useEffect(() => {
		const lapped = laps > lastLaps.current;
		lastLaps.current = laps;
		if (!(didJustFinish || lapped)) {
			return;
		}
		finished(plays.current <= 1);
		if (lapped && playing.current) {
			plays.current += 1;
			played(false);
		} else {
			armed.current = true;
		}
	}, [didJustFinish, laps]);
}
