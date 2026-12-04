import { useAuth } from "@clerk/expo";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { zustandJSONStorage } from "@/lib/storage/unified-storage";
import {
	afterErased,
	afterStart,
	type Composing,
	type KeptWords,
	keptWordsFor,
	nothingKept,
	validKeptWords,
	withChange,
	wordsKept,
} from "./words-keep";

/**
 * The composer's words, shared with the Sections sheet (#1001), which is
 * its own route over the composer, and kept on the device until a piece
 * starts from them (#1008), owner-tagged (`words-keep.ts`). Signed out, or
 * under another account, there are none; `WordsEraseHost` drops them once
 * the server says a wipe or deletion began after they were saved.
 */
const VERSION = 1;

const useKept = create<KeptWords>()(
	persist((): KeptWords => nothingKept(null), {
		merge: (stored, current) => ({ ...current, ...validKeptWords(stored) }),
		migrate: (stored) => stored as KeptWords,
		name: "xolace-piece-words",
		storage: createJSONStorage(() => zustandJSONStorage),
		version: VERSION,
	})
);

const useOwner = () => useAuth().userId ?? null;

/** One of the signed-in maker's words, the length, `picked` or `madeFrom`. */
export function useComposing<K extends keyof Composing>(key: K): Composing[K] {
	const owner = useOwner();
	return useKept((k) => keptWordsFor(k, owner)[key]);
}

/** Changes the maker's words, and clears them once a piece starts. */
export function useUpdateWords() {
	const owner = useOwner();
	const set = (next: (k: KeptWords, owner: string) => KeptWords) => {
		if (owner) {
			useKept.setState(next(useKept.getState(), owner));
		}
	};
	return {
		started: () => set((k, o) => afterStart(k, o, Date.now())),
		update: (change: (s: Composing) => Partial<Composing>) =>
			set((k, o) => withChange(k, o, Date.now(), change)),
	};
}

/** Whether the signed-in maker has words kept, and dropping them once erased. */
export function useKeptWords() {
	const owner = useOwner();
	return {
		dropIfErased: (erasedAt: number | null) => {
			const k = useKept.getState();
			if (k.owner === owner) {
				useKept.setState(afterErased(k, erasedAt));
			}
		},
		hasWords: useKept((k) => wordsKept(keptWordsFor(k, owner))),
	};
}

/** A wipe, or account deletion, asked for on this device (#1008): its kept words go. */
export function wipePieceWords() {
	useKept.setState(nothingKept(null));
}
