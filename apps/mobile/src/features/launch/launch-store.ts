import { useLayoutEffect } from "react";
import { create } from "zustand";
import { LAUNCH_PHONE_SCHEME } from "@/lib/native-appearance";
import {
	type HoldReason,
	initialLaunch,
	isRevealed,
	type LaunchLanding,
	type LaunchScheme,
	type LaunchState,
	launchStep,
} from "./launch-model";

interface Actions {
	done: () => void;
	hold: (reason: HoldReason) => () => void;
	land: (landing: LaunchLanding | null) => void;
	/** `still`: Reduce Motion, so the cover fades wherever it leaves to. */
	leave: (still: boolean) => void;
	replay: (scheme: LaunchScheme) => void;
	reveal: () => void;
}

/**
 * Set once the cover has left, on the JS global so it outlives this module: a dev fast refresh of
 * this file makes a new store, which must not put the cover back up over the running app. A reload
 * starts a new JS context, and the cover with it.
 */
const launchGlobal = globalThis as { __xolaceLaunchLeft?: boolean };

export const useLaunch = create<LaunchState & Actions>()((set) => ({
	...initialLaunch(LAUNCH_PHONE_SCHEME),
	...(launchGlobal.__xolaceLaunchLeft ? { phase: "gone" as const } : {}),
	done: () => set((s) => launchStep(s, { type: "done" })),
	hold: (reason) => {
		set((s) => launchStep(s, { reason, type: "hold" }));
		let released = false;
		return () => {
			if (released) {
				return;
			}
			released = true;
			set((s) => launchStep(s, { reason, type: "release" }));
		};
	},
	land: (landing) => set((s) => launchStep(s, { landing, type: "land" })),
	leave: (still) => {
		launchGlobal.__xolaceLaunchLeft = true;
		set((s) => launchStep(s, { still, type: "leave" }));
	},
	replay: (scheme) => set((s) => launchStep(s, { scheme, type: "replay" })),
	reveal: () => set((s) => launchStep(s, { type: "reveal" })),
}));

export function useLaunchHold(active: boolean, reason: HoldReason): void {
	// biome-ignore lint/plugin/no-unreasoned-effect: holds the launch cover in its store while active, before paint.
	useLayoutEffect(() => {
		if (!active) {
			return;
		}
		return useLaunch.getState().hold(reason);
	}, [active, reason]);
}

/** What the cover's dots become if it leaves while this screen is in view. */
export function useLaunchLanding(landing: LaunchLanding | null): void {
	// biome-ignore lint/plugin/no-unreasoned-effect: tells the launch store where the cover's dots can land, before paint.
	useLayoutEffect(() => {
		const { land } = useLaunch.getState();
		land(landing);
		return () => land(null);
	}, [landing]);
}

export function useLaunchRevealed(): boolean {
	return useLaunch((s) => isRevealed(s.phase));
}
