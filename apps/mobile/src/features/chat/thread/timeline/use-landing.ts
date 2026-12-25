import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { TimelineRow } from "./rows";

/** Long enough for a row to have risen; after it, scrolling back never replays the rise. */
const SETTLE_MS = 400;

/**
 * Which rows rise in: those above `settledSeq`, at the end of the thread. Yours calls `onMine`,
 * and keeps its id as the server's number replaces its own, so it lands once.
 */
export function useLanding(rows: TimelineRow[], onMine: () => void): number {
	const newest = rows.findLast((row) => row.kind === "message");
	const seq = newest?.seq ?? 0;
	const id = newest?.id;
	const landedId = useRef(id);
	const [settledSeq, setSettledSeq] = useState(seq);
	const land = useEffectEvent(() => {
		if (newest?.mine) {
			onMine();
		}
	});
	// biome-ignore lint/plugin/no-unreasoned-effect: a native scroll and a timer when the server's list gains a message.
	useEffect(() => {
		if (seq === settledSeq) {
			return;
		}
		if (seq > settledSeq && id !== landedId.current) {
			land();
		}
		landedId.current = id;
		const timer = setTimeout(() => setSettledSeq(seq), SETTLE_MS);
		return () => clearTimeout(timer);
	}, [id, seq, settledSeq]);
	return settledSeq;
}
