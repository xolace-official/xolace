import { create } from "zustand";

/** How many are under way. Outside the screen, which they can leave and open again before one ends. */
const useSaves = create<number>(() => 0);

/** What the server has isn't yet what they asked for last. */
export const isSavingPreviews = () => useSaves.getState() > 0;

export const useSavingPreviews = () => useSaves((underWay) => underWay > 0);

/** Convex sends them in order, so the last one asked for stands. */
export async function savePreviews(save: () => Promise<unknown>) {
	useSaves.setState((underWay) => underWay + 1);
	try {
		await save();
	} finally {
		useSaves.setState((underWay) => underWay - 1);
	}
}
