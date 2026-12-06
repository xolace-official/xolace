import { api } from "@xolace/backend/api";
import { useMutation } from "convex/react";
import { useEffect, useState } from "react";
import type { Reach } from "@/lib/connection/connection-model";
import { clockRetryIn, serverOffset } from "./server-clock";

// Kept for the run: a clock's offset barely moves, so one trip will do.
let known: number | null = null;

/** The offset a trip has told this run, for stamping what's saved; else null. */
export const knownOffset = () => known;

/**
 * How far Xolace's clock is ahead of the phone's (#1009), asked once a run
 * when Xolace can be reached; null until a trip has told. A trip too slow
 * to tell, or one that fails, is asked again after a wait
 * (`clockRetryIn`) for as long as it's needed and Xolace can be reached. A
 * caller that may never need it passes `needed`, and nothing is asked
 * until it does.
 */
export function useServerClock(reach: Reach, needed = true): number | null {
	const clock = useMutation(api.pieces.make.clock);
	const [offset, setOffset] = useState(known);
	const [failed, setFailed] = useState(0);
	useEffect(() => {
		if (!needed || reach !== "reachable" || offset !== null) {
			return;
		}
		let live = true;
		let retry: ReturnType<typeof setTimeout> | undefined;
		// No offset yet: taps go without a time, as from an older app.
		const askAgain = () => {
			if (live) {
				retry = setTimeout(() => setFailed((n) => n + 1), clockRetryIn(failed));
			}
		};
		const sentAt = Date.now();
		clock({})
			.then((serverNow) => {
				const measured = serverOffset({
					receivedAt: Date.now(),
					sentAt,
					serverNow,
				});
				if (measured === null) {
					askAgain();
					return;
				}
				known = measured;
				if (live) {
					setOffset(measured);
				}
			})
			.catch(askAgain);
		return () => {
			live = false;
			clearTimeout(retry);
		};
	}, [needed, reach, offset, clock, failed]);
	return offset;
}
