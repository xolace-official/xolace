import { api } from "@xolace/backend/api";
import { useMutation } from "convex/react";
import { useEffect, useState } from "react";
import { AppState } from "react-native";
import type { Reach } from "@/lib/connection/connection-model";
import { clockRetryIn, serverOffset } from "./server-clock";

// Kept while the app stays in front: a clock's offset barely moves unless
// the phone's clock is set, and setting it takes leaving the app.
let known: number | null = null;

/**
 * The offset a trip has told since the app last came to the front, for
 * stamping what's saved; else null.
 */
export const knownOffset = () => known;

/**
 * How far Xolace's clock is ahead of the phone's (#1009), asked when
 * Xolace can be reached and again each time the app comes back to the
 * front, since the phone's clock may have been set meanwhile; null until a
 * trip has told. A trip too slow
 * to tell, or one that fails, is asked again after a wait
 * (`clockRetryIn`) for as long as it's needed and Xolace can be reached. A
 * caller that may never need it passes `needed`, and nothing is asked
 * until it does.
 */
export function useServerClock(reach: Reach, needed = true): number | null {
	const clock = useMutation(api.pieces.make.clock);
	const [offset, setOffset] = useState(known);
	const [failed, setFailed] = useState(0);
	const [fronts, setFronts] = useState(0);
	// biome-ignore lint/plugin/no-unreasoned-effect: forgets the server clock offset each time the app comes to the front (AppState).
	useEffect(() => {
		const sub = AppState.addEventListener("change", (next) => {
			if (next === "active") {
				known = null;
				setOffset(null);
				setFailed(0);
				setFronts((n) => n + 1);
			}
		});
		return () => sub.remove();
	}, []);
	// biome-ignore lint/correctness/useExhaustiveDependencies: fronts is a trigger: each return to the front asks again, even when offset was already null.
	// biome-ignore lint/plugin/no-unreasoned-effect: measures the server clock's offset (Convex), retrying until it can.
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
				// A trip from before the app last came to the front can't tell.
				if (live) {
					known = measured;
					setOffset(measured);
				}
			})
			.catch(askAgain);
		return () => {
			live = false;
			clearTimeout(retry);
		};
	}, [needed, reach, offset, clock, failed, fronts]);
	return offset;
}
