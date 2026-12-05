import { useEffect, useRef } from "react";

/** What a player says about how far a play got. */
type Heard = { didJustFinish: boolean; isPlaying: boolean; laps: number };

/**
 * A piece's plays and finishes (#1011), from a player's status: `played`
 * once per start, not per pause and resume, and again only after it played
 * to the end; `finished` each time it plays to the end, looping included.
 * Each gets `first`: whether it's this player's first play, so a replay of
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
	const latest = useRef(marks);
	useEffect(() => {
		latest.current = marks;
	});
	const armed = useRef(true);
	const plays = useRef(0);
	const lastLaps = useRef(heard.laps);
	const { isPlaying, didJustFinish, laps } = heard;

	useEffect(() => {
		if (isPlaying && armed.current) {
			armed.current = false;
			plays.current += 1;
			latest.current.played(plays.current === 1);
		}
	}, [isPlaying]);

	useEffect(() => {
		const lapped = laps > lastLaps.current;
		lastLaps.current = laps;
		if (didJustFinish || lapped) {
			armed.current = true;
			latest.current.finished(plays.current <= 1);
		}
	}, [didJustFinish, laps]);
}
