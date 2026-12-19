import { useEffect, useRef, useState } from "react";
import type { ClockEvents } from "./clock-config";

export function useEmit(events: ClockEvents): ClockEvents {
	const latest = useRef(events);
	// biome-ignore lint/plugin/no-unreasoned-effect: keeps the clock's events reading this render's handlers; the clock's worklets run them through `scheduleOnRN`, so they can't be effect events.
	useEffect(() => {
		latest.current = events;
	});
	const [emit] = useState<ClockEvents>(() => ({
		beatEnd: (s) => latest.current.beatEnd(s),
		doneReady: (s) => latest.current.doneReady(s),
		linkReady: () => latest.current.linkReady(),
		phase: (...a) => latest.current.phase(...a),
		pulse: (s) => latest.current.pulse(s),
	}));
	return emit;
}
