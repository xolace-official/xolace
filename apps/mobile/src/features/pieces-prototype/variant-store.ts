/**
 * PROTOTYPE (wayfinder "Where makers start a piece and find their pieces", #987).
 * Throwaway: never merged. Three placements of the Create button and the "your pieces"
 * home, switched from the floating pill in dev builds.
 *
 * A  Explore: a "Make a piece" card under the doors and a "Your pieces" shelf.
 * B  Make tab: a separate glass "+" tab beside the tab bar; its screen is your pieces.
 * C  Today + You: a Make chip on Today and a "Your pieces" tab on You.
 */
import { useSyncExternalStore } from "react";

export const VARIANTS = [
	{ key: "A", name: "Explore" },
	{ key: "B", name: "Make tab" },
	{ key: "C", name: "Today + You" },
] as const;

export type VariantKey = (typeof VARIANTS)[number]["key"];

let current: VariantKey = "B"; // #986: #987 chose the Make tab
const listeners = new Set<() => void>();

export function setVariant(next: VariantKey) {
	current = next;
	for (const l of listeners) {
		l();
	}
}

export function cycleVariant(step: 1 | -1) {
	const i = VARIANTS.findIndex((v) => v.key === current);
	const n = VARIANTS.length;
	setVariant(VARIANTS[(i + step + n) % n].key);
}

export function useVariant(): VariantKey {
	return useSyncExternalStore(
		(l) => {
			listeners.add(l);
			return () => listeners.delete(l);
		},
		() => current
	);
}
