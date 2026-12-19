import { useEffect, useState } from "react";
import { SLOW_MS } from "../reflect-model";

export function useWaitClock(waiting: boolean): boolean {
	const [slow, setSlow] = useState(false);
	if (!waiting && slow) {
		setSlow(false);
	}
	// biome-ignore lint/plugin/no-unreasoned-effect: a timer that marks the wait slow.
	useEffect(() => {
		if (!waiting) {
			return;
		}
		const t = setTimeout(() => setSlow(true), SLOW_MS);
		return () => clearTimeout(t);
	}, [waiting]);
	return slow;
}
