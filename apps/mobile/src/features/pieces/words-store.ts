import type { Id } from "@xolace/backend/dataModel";
import { create } from "zustand";
import { NO_WORDS, type Words } from "./words-model";

/**
 * The composer's words, shared with the Sections sheet (#1001), which is
 * its own route over the composer. Lives as long as the composer: the
 * composer's data hook empties it when the composer closes, so words never
 * outlive it (device persistence is #995 story 25, not this).
 */
type State = {
	words: Words;
	/** The maker picked a length: Lyrics no longer moves it (#1000). */
	picked: boolean;
	/** The piece Make again put these words back from (#1007), until one starts. */
	madeFrom: Id<"pieces"> | null;
	update: (
		change: (s: Pick<State, "madeFrom" | "picked" | "words">) => Partial<State>
	) => void;
	reset: () => void;
};

export const useWordsStore = create<State>()((set) => ({
	madeFrom: null,
	picked: false,
	reset: () => set({ madeFrom: null, picked: false, words: NO_WORDS }),
	update: (change) => set((s) => change(s)),
	words: NO_WORDS,
}));
