import { createContext, use, useEffect, useSyncExternalStore } from "react";
import {
	type ConnectionFlags,
	type ConnectionModel,
	type Reach,
	reachOf,
} from "./connection-model";

/** Filled by `ConnectionProvider`; null before it mounts, when every flag reads false. */
export const ConnectionContext = createContext<ConnectionModel | null>(null);

const NO_SUBSCRIPTION = () => () => undefined;

// Only the boolean, so a component re-renders when its flag flips, not on every Convex request.
function useFlag(flag: keyof ConnectionFlags): boolean {
	const model = use(ConnectionContext);
	return useSyncExternalStore(
		model?.subscribe ?? NO_SUBSCRIPTION,
		() => model?.flags()[flag] ?? false
	);
}

/** The device has had no internet for 3 seconds in a row. */
export const useOffline = (): boolean => useFlag("offline");

/** Xolace's connection has been down for 3 seconds in a row, or the device is offline. */
export const useCantReachXolace = (): boolean => useFlag("cantReachXolace");

/**
 * Connected this moment, as far as the phone knows. For what hands something to Convex that must
 * not wait there: the flags above stay false for the first 3 seconds. What people read goes by
 * those, or it would flicker.
 */
export const useConnected = (): boolean => useFlag("connected");

/**
 * For the root gate, which says here whether it waits to hear who is signed in: that has gone
 * unanswered for 10 seconds, though Xolace can be reached. The wait is timed in the model, since
 * each new try to load Clerk mounts the gate anew.
 */
export function useSignInStalled(waiting: boolean): boolean {
	const model = use(ConnectionContext);
	// biome-ignore lint/plugin/no-unreasoned-effect: tells the connection model, which outlives this tree, that the gate waits.
	useEffect(() => model?.send({ type: "sign-in", waiting }), [model, waiting]);
	return useFlag("signInStalled") && waiting;
}

/** The first two as one answer, for copy that says "offline" only when the device is. */
export const useReach = (): Reach =>
	reachOf({ cantReachXolace: useCantReachXolace(), offline: useOffline() });
