import { useAuth } from "@clerk/expo";
import type { Id } from "@xolace/backend/dataModel";
import { createContext, createElement, type ReactNode, use } from "react";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { zustandJSONStorage } from "@/lib/storage/unified-storage";
import { NO_PROVENANCE, type Provenance } from "./composed-model";
import { knownOffset } from "./use-server-clock";
import {
	afterErased,
	afterStart,
	type Composing,
	type KeptWords,
	keptWordsFor,
	nothingKept,
	TWIG_START,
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

/**
 * Kindling's composer (#1010): the words for one twig's piece, by twig,
 * apart from Make's kept words and in memory only. Nothing about a
 * session's mood is kept on the device; a failed piece's words come back
 * from the server instead.
 */
const useTwigWords = create<Partial<Record<string, Composing>>>()(() => ({}));

type TwigId = Id<"path_steps">;

const TwigSlot = createContext<TwigId | null>(null);

/** The composer and its Sections sheet, writing one twig's words (#1010). */
export function TwigWords({
	twig,
	children,
}: {
	twig: TwigId | undefined;
	children: ReactNode;
}) {
	return createElement(TwigSlot, { value: twig ?? null }, children);
}

/** The twig the composer is making a piece for (#1010); null in Make. */
export const useTwigSlot = () => use(TwigSlot);

/** One of the signed-in maker's words, the length, `picked` or `madeFrom`. */
export function useComposing<K extends keyof Composing>(key: K): Composing[K] {
	const owner = useOwner();
	const twig = useTwigSlot();
	const kept = useKept((k) => keptWordsFor(k, owner)[key]);
	const forTwig = useTwigWords((w) => (twig && w[twig]) || TWIG_START);
	return twig ? forTwig[key] : kept;
}

/** Whether the twig's composer has words yet: until then it drafts them (#1010). */
export const useTwigSeeded = (twig: TwigId | null) =>
	useTwigWords((w) => (twig ? w[twig] !== undefined : true));

/** Changes the maker's words, and clears them once a piece starts. */
export function useUpdateWords() {
	const owner = useOwner();
	const twig = useTwigSlot();
	const set = (next: (k: KeptWords, owner: string) => KeptWords) => {
		if (owner) {
			useKept.setState(next(useKept.getState(), owner));
		}
	};
	if (twig) {
		const change = (c: (s: Composing) => Partial<Composing>) =>
			useTwigWords.setState((w) => {
				const now = w[twig] ?? TWIG_START;
				return { [twig]: { ...now, ...c(now) } };
			});
		return {
			started: () =>
				useTwigWords.setState((w) => ({ ...w, [twig]: undefined })),
			update: change,
		};
	}
	const stamp = () => ({ now: Date.now(), offset: knownOffset() });
	return {
		started: () => set((k, o) => afterStart(k, o, stamp())),
		update: (change: (s: Composing) => Partial<Composing>) =>
			set((k, o) => withChange(k, o, stamp(), change)),
	};
}

/**
 * Whether the signed-in maker has words kept, whether they carry the offset
 * they were saved with (`placed`), and dropping them once erased.
 */
export function useKeptWords() {
	const owner = useOwner();
	return {
		dropIfErased: (erasedAt: number | null, offset: number | null) => {
			const k = useKept.getState();
			if (k.owner === owner) {
				useKept.setState(afterErased(k, erasedAt, offset));
			}
		},
		hasWords: useKept((k) => wordsKept(keptWordsFor(k, owner))),
		placed: useKept((k) => keptWordsFor(k, owner).savedOffset !== null),
	};
}

/**
 * Where each composer's words came from (#1011), for `piece_started`'s
 * flags: by owner for Make, by twig for Kindling. In memory only, and flags
 * only: never words of a session.
 */
const useProvenances = create<Partial<Record<string, Provenance>>>()(
	() => ({})
);

/** The composer's provenance: read it at generate, change it as words arrive. */
export function useProvenance() {
	const owner = useOwner();
	const twig = useTwigSlot();
	const key = twig ?? `make:${owner}`;
	return {
		change: (next: (p: Provenance) => Provenance) =>
			useProvenances.setState((all) => ({
				[key]: next(all[key] ?? NO_PROVENANCE),
			})),
		/** A piece started: the next words start afresh. */
		forget: () => useProvenances.setState({ [key]: undefined }),
		read: (): Provenance => useProvenances.getState()[key] ?? NO_PROVENANCE,
	};
}

/** A wipe, or account deletion, asked for on this device (#1008): its kept words go. */
export function wipePieceWords() {
	useKept.setState(nothingKept(null));
	useTwigWords.setState({}, true);
	useProvenances.setState({}, true);
}
