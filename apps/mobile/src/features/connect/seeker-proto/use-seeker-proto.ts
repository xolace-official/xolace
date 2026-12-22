// PROTOTYPE (throwaway, #1290). One in-memory seeker: where they are, what they asked for
// and the scenario the switcher sets. No persistence, no backend.
import { useSyncExternalStore } from "react";
import { tap } from "@/lib/haptics";
import {
	type Outcome,
	type ProtoXolacer,
	type Refusal,
	XOLACERS,
} from "./seeker-fixtures";

export type Take = "a" | "b" | "c" | "d";
/** The screens a take can be on. Not every take uses every one. */
export type Screen = "connect" | "roster" | "profile" | "request";

export interface SeekerState {
	hasPlus: boolean;
	/** The take's primer (sheet in A, card in B, pages in C) is showing. */
	primer: boolean;
	primerSeen: boolean;
	refusal: Refusal;
	request: { status: Outcome; xolacerId: string } | null;
	screen: Screen;
	/** C's waiting sheet, B's profile sheet. */
	sheet: "status" | "peek" | null;
	xolacerId: string;
}

const fresh = (): SeekerState => ({
	hasPlus: false,
	primer: false,
	primerSeen: false,
	refusal: "none",
	request: null,
	screen: "connect",
	sheet: null,
	xolacerId: XOLACERS[0].id,
});

let state = fresh();
const listeners = new Set<() => void>();
const set = (next: Partial<SeekerState>) => {
	state = { ...state, ...next };
	for (const l of listeners) {
		l();
	}
};

export const actions = {
	/** The ask button: the primer first, the first time only. */
	ask: () => {
		if (state.primerSeen) {
			actions.send();
			return;
		}
		set({ primer: true });
	},
	closePrimer: () => set({ primer: false }),
	closeSheet: () => set({ sheet: null }),
	go: (screen: Screen, xolacerId?: string) =>
		set({ screen, sheet: null, xolacerId: xolacerId ?? state.xolacerId }),
	open: (xolacerId: string) => set({ sheet: null, xolacerId }),
	peek: (xolacerId: string) => set({ sheet: "peek", xolacerId }),
	reset: () => set(fresh()),
	send: () => {
		tap();
		set({
			primer: false,
			primerSeen: true,
			request: { status: "requested", xolacerId: state.xolacerId },
		});
	},
	setHasPlus: (hasPlus: boolean) => set({ hasPlus }),
	/** The answer arrives (or the 48h runs out). With no request yet, asks Amara first. */
	setOutcome: (status: Outcome) =>
		set({
			request: {
				status,
				xolacerId: state.request?.xolacerId ?? XOLACERS[0].id,
			},
		}),
	setPrimerSeen: (primerSeen: boolean) => set({ primerSeen }),
	setRefusal: (refusal: Refusal) => set({ refusal }),
	showStatus: () => set({ sheet: "status" }),
};

export function useSeeker(): SeekerState {
	return useSyncExternalStore(
		(l) => {
			listeners.add(l);
			return () => listeners.delete(l);
		},
		() => state
	);
}

export const xolacerOf = (id: string): ProtoXolacer =>
	XOLACERS.find((x) => x.id === id) ?? XOLACERS[0];

/**
 * What stands between this seeker and asking this Xolacer, worked out up front (the server
 * knows all of it before the tap). `null`: they can ask. A request already to them wins:
 * then the screen shows that request, not a refusal.
 */
export function blockerFor(
	s: SeekerState,
	x: ProtoXolacer
): Exclude<Refusal, "none"> | "notTaking" | null {
	if (s.request?.xolacerId === x.id && s.request.status !== "expired") {
		return null;
	}
	if (s.refusal === "seekerLimit" || s.refusal === "pending") {
		return s.refusal;
	}
	if (x.full) {
		return "notTaking";
	}
	return s.refusal === "none" ? null : s.refusal;
}

/** The request to this Xolacer, if there is one. */
export const requestTo = (s: SeekerState, x: ProtoXolacer) =>
	s.request?.xolacerId === x.id ? s.request.status : null;
