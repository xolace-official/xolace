import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { TimelineRow } from "./rows";

/** Long enough for a row to have risen; after it, scrolling back never replays the rise. */
const SETTLE_MS = 400;

/**
 * Which rows rise in: those above `settledPlace`, at the end of the thread. Yours calls `onMine`,
 * and keeps its id as the server's place replaces its own, so it lands once. `away`: what comes
 * at the end is only further down, so nothing lands.
 */
export function useLanding(
	rows: TimelineRow[],
	away: boolean,
	onMine: () => void
): number {
	const newest = rows.findLast((row) => row.kind === "message");
	const place = newest?.place ?? 0;
	const id = newest?.id;
	const landedId = useRef(id);
	const [settledPlace, setSettledPlace] = useState(place);
	const land = useEffectEvent(() => {
		if (newest?.mine) {
			onMine();
		}
	});
	// biome-ignore lint/plugin/no-unreasoned-effect: a native scroll and a timer when the server's list gains a message.
	useEffect(() => {
		if (place === settledPlace) {
			return;
		}
		if (away) {
			landedId.current = id;
			setSettledPlace(place);
			return;
		}
		if (place > settledPlace && id !== landedId.current) {
			land();
		}
		landedId.current = id;
		const timer = setTimeout(() => setSettledPlace(place), SETTLE_MS);
		return () => clearTimeout(timer);
	}, [away, id, place, settledPlace]);
	return away ? Number.POSITIVE_INFINITY : settledPlace;
}
