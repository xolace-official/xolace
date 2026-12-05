import { useEffect, useRef } from "react";

/** What a player says about how far a play got. */
type Heard = { didJustFinish: boolean; isPlaying: boolean; laps: number };

/**
 * A piece's plays and finishes (#1011), from a player's status: `played`
 * once per start, not per pause and resume, and again only after it played
 * to the end; `finished` each time it plays to the end, looping included.
 * Draws and sends nothing itself: the caller's data hook tracks them.
 */
export function useListenMarks(
	heard: Heard,
	marks: { played: () => void; finished: () => void }
) {
	// The latest callbacks, so a new render's don't count as a new play.
	const latest = useRef(marks);
	useEffect(() => {
		latest.current = marks;
	});
	const armed = useRef(true);
	const lastLaps = useRef(heard.laps);
	const { isPlaying, didJustFinish, laps } = heard;

	useEffect(() => {
		if (isPlaying && armed.current) {
			armed.current = false;
			latest.current.played();
		}
	}, [isPlaying]);

	useEffect(() => {
		const lapped = laps > lastLaps.current;
		lastLaps.current = laps;
		if (didJustFinish || lapped) {
			armed.current = true;
			latest.current.finished();
		}
	}, [didJustFinish, laps]);
}
