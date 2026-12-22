import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { syncJSONStorage } from "@/lib/storage/unified-storage";
import { type KeptLink, NOTHING_KEPT } from "./pending-link-model";
import { type Stored, storedForEveryBundle, validStored } from "./stored-links";

const EMPTY: Stored = { installReferrerRead: false, kept: {} };

/**
 * What each link kind keeps between a link (or the referrer, or a typed value)
 * and its screen. On the device, not the account: whoever signs in on it next
 * opens it. Read synchronously, so `+native-intent` can keep a value before the
 * app has rendered.
 */
export const usePendingLinks = create<Stored>()(
	persist((): Stored => EMPTY, {
		// Reads gifts-only data too (`validStored`), and writes it beside the kinds
		// (`storedForEveryBundle`). Same version, so a rolled-back bundle reads it.
		merge: (stored, current) => ({ ...current, ...validStored(stored) }),
		// Named when gifts were the one kind; kept so what a device holds survives.
		name: "xolace-pending-gift",
		partialize: storedForEveryBundle,
		// In order: a stale write would open a link again at the next launch.
		storage: createJSONStorage(() => syncJSONStorage),
		version: 1,
	})
);

export const keptOf = (state: Stored, kindName: string): KeptLink =>
	state.kept[kindName] ?? NOTHING_KEPT;

export const withKept = (
	state: Stored,
	kindName: string,
	change: Partial<KeptLink>
): Stored["kept"] => ({
	...state.kept,
	[kindName]: { ...keptOf(state, kindName), ...change },
});

export const setKept = (kindName: string, change: Partial<KeptLink>) =>
	usePendingLinks.setState((state) => ({
		kept: withKept(state, kindName, change),
	}));

/** Tests only. */
export const emptyLinkStore = () => usePendingLinks.setState(EMPTY);
