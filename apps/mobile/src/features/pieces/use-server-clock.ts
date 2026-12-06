import { api } from "@xolace/backend/api";
import { useMutation } from "convex/react";
import { useEffect, useState } from "react";
import type { Reach } from "@/lib/connection/connection-model";
import { serverOffset } from "./server-clock";

// Kept for the run: a clock's offset barely moves, so one trip will do.
let known: number | null = null;

/**
 * How far Xolace's clock is ahead of the phone's (#1009), asked once a run
 * when Xolace can be reached; null until a trip has told. A caller that
 * may never need it passes `needed`, and nothing is asked until it does.
 */
export function useServerClock(reach: Reach, needed = true): number | null {
	const clock = useMutation(api.pieces.make.clock);
	const [offset, setOffset] = useState(known);
	useEffect(() => {
		if (!needed || reach !== "reachable" || offset !== null) {
			return;
		}
		let live = true;
		const sentAt = Date.now();
		clock({})
			.then((serverNow) => {
				const measured = serverOffset({
					receivedAt: Date.now(),
					sentAt,
					serverNow,
				});
				if (measured !== null) {
					known = measured;
				}
				if (live) {
					setOffset(measured);
				}
			})
			.catch(() => {
				// No offset: taps go without a time, as from an older app.
			});
		return () => {
			live = false;
		};
	}, [needed, reach, offset, clock]);
	return offset;
}
