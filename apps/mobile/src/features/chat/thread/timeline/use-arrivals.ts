import { useIsFocused } from "expo-router/react-navigation";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { tap } from "@/lib/haptics";
import type { TimelineRow } from "./rows";

/** Long enough for a row to have risen; after it, scrolling back never replays the rise. */
const SETTLE_MS = 400;

/**
 * Tells a message that lands while the thread is open from one that was there, or was paged
 * in: those above `settledSeq` have just landed. Theirs ticks; yours calls `onMine`. Yours
 * keeps its id as the server's number replaces its own, so it lands once.
 */
export function useArrivals(rows: TimelineRow[], onMine: () => void): number {
	const newest = rows.findLast((row) => row.kind === "message");
	const seq = newest?.seq ?? 0;
	const id = newest?.id;
	const landedId = useRef(id);
	const [settledSeq, setSettledSeq] = useState(seq);
	const focused = useIsFocused();
	const land = useEffectEvent(() => {
		if (newest?.mine) {
			onMine();
		} else if (focused) {
			tap();
		}
	});
	// biome-ignore lint/plugin/no-unreasoned-effect: a haptic, a native scroll and a timer when the server's list gains a message.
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
