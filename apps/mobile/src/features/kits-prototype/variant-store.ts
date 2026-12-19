/**
 * PROTOTYPE (wayfinder "How a user makes a support kit", #1191). Throwaway: never merged.
 * Four ways to make a kit, switched from the floating pill in dev builds. Each is reached
 * by the same three paths in (from scratch, from your tools, remix an installed kit).
 *
 * A  Draft page: Xolace drafts the whole kit at once; you fix it on one page and save.
 * B  Step by step: what it's for, pick items, tidy the words, name it. You commit each step.
 * C  Chat: Xolace asks a few questions in a thread while the kit builds above it.
 * D  Draft + steps: A's whole draft, shown as B's four steps as cards. Open any, walk
 *    them in order, or save straight away.
 *
 * Also held here, in memory only: today's weight (sharing is only offered on lighter
 * days) and the kits saved in this session.
 */
import { useSyncExternalStore } from "react";
import type { ProtoDraft } from "./fixtures";

export const VARIANTS = [
	{ key: "A", name: "Draft page" },
	{ key: "B", name: "Step by step" },
	{ key: "C", name: "Chat" },
	{ key: "D", name: "Draft + steps" },
] as const;

export type VariantKey = (typeof VARIANTS)[number]["key"];
export type DayWeight = "lighter" | "heavy";

interface State {
	day: DayWeight;
	lastSaved: ProtoDraft | null;
	saved: ProtoDraft[];
	variant: VariantKey;
}

let state: State = { day: "lighter", lastSaved: null, saved: [], variant: "A" };
const listeners = new Set<() => void>();

function set(next: Partial<State>) {
	state = { ...state, ...next };
	for (const l of listeners) {
		l();
	}
}

export function cycleVariant(step: 1 | -1) {
	const i = VARIANTS.findIndex((v) => v.key === state.variant);
	const n = VARIANTS.length;
	set({ variant: VARIANTS[(i + step + n) % n].key });
}

export const setDay = (day: DayWeight) => set({ day });

export function saveKit(kit: ProtoDraft) {
	set({ lastSaved: kit, saved: [kit, ...state.saved] });
}

export function useProto(): State {
	return useSyncExternalStore(
		(l) => {
			listeners.add(l);
			return () => listeners.delete(l);
		},
		() => state
	);
}
