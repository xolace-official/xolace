/**
 * PROTOTYPE (wayfinder "The shelf and a support kit's page", #1192). Throwaway: never merged.
 *
 * Two things switch from the floating pill, each on its own screens:
 *
 * The shelf (where it lives, how it's ordered):
 *   A  In Explore, curated: a Kits section on Explore and a shelf of need chips and
 *      rails the Xolace team orders. Same for everyone.
 *   B  In Your kits, for you: under You. Opens on "For what's coming" (fit to this user:
 *      anticipated moments and tools that keep helping), then needs to browse.
 *   C  Need first, both: "What's going on?" One list of needs; inside a need, one
 *      curated "Start here", then the rest by fit.
 *
 * A kit's page:
 *   1  Page: the kit, its items to look through, the maker below.
 *   2  Person first: who made it and why, then the items one card at a time.
 *   3  Mix (asked for after the first look): page 1's top, page 2's item cards.
 *   4  Album: references from the sample apps (Apple Music album page, Bluesky's starter
 *      pack, amber's pile cover and zoom). Add in the top block, no dialog.
 *
 * In memory only: installed kits, blocked makers, hidden (reported) kits.
 */
import { useSyncExternalStore } from "react";

export const SHELF_VARIANTS = [
	{ key: "A", name: "In Explore · curated" },
	{ key: "B", name: "In Your kits · for you" },
	{ key: "C", name: "Need first · both" },
] as const;

export const PAGE_VARIANTS = [
	{ key: "1", name: "Page" },
	{ key: "2", name: "Person first" },
	{ key: "3", name: "Mix: 1's top, 2's cards" },
	{ key: "4", name: "Album · from the sample apps" },
] as const;

export type ShelfVariant = (typeof SHELF_VARIANTS)[number]["key"];
export type PageVariant = (typeof PAGE_VARIANTS)[number]["key"];
export type Dimension = "shelf" | "page";

interface State {
	blocked: string[];
	hidden: string[];
	installed: string[];
	page: PageVariant;
	shelf: ShelfVariant;
}

let state: State = {
	blocked: [],
	hidden: [],
	installed: ["sunday-efua"],
	page: "4",
	shelf: "A",
};
const listeners = new Set<() => void>();

function set(next: Partial<State>) {
	state = { ...state, ...next };
	for (const l of listeners) {
		l();
	}
}

export function cycle(dim: Dimension, step: 1 | -1) {
	const list = dim === "shelf" ? SHELF_VARIANTS : PAGE_VARIANTS;
	const i = list.findIndex((v) => v.key === state[dim]);
	const n = list.length;
	set({ [dim]: list[(i + step + n) % n].key });
}

export const variantName = (dim: Dimension, key: string) =>
	(dim === "shelf" ? SHELF_VARIANTS : PAGE_VARIANTS).find((v) => v.key === key)
		?.name ?? "";

export const toggleInstall = (id: string) =>
	set({
		installed: state.installed.includes(id)
			? state.installed.filter((k) => k !== id)
			: [...state.installed, id],
	});

export const blockMaker = (key: string) =>
	set({ blocked: [...state.blocked, key] });

export const hideKit = (id: string) => set({ hidden: [...state.hidden, id] });

export const resetShelf = () => set({ blocked: [], hidden: [] });

export function useShelf(): State {
	return useSyncExternalStore(
		(l) => {
			listeners.add(l);
			return () => listeners.delete(l);
		},
		() => state
	);
}
