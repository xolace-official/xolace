import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { zustandJSONStorage } from "@/lib/storage/unified-storage";

/** Enough to cover every live path's offers, without growing forever. */
const KEEP = 200;

interface OffersShown {
	ids: readonly string[];
}

const validIds = (stored: unknown): OffersShown => {
	const ids =
		typeof stored === "object" && stored !== null
			? (stored as { ids?: unknown }).ids
			: undefined;
	return {
		ids: Array.isArray(ids)
			? ids.filter((id): id is string => typeof id === "string")
			: [],
	};
};

/**
 * Twigs whose Make offer was counted as shown (#1011), kept on the device so
 * `piece_offer_shown` goes once per twig, the first time its card offers
 * it, not once per launch.
 */
const useOffersShown = create<OffersShown>()(
	persist((): OffersShown => ({ ids: [] }), {
		merge: (stored, current) => ({ ...current, ...validIds(stored) }),
		name: "xolace-kindling-offers-shown",
		storage: createJSONStorage(() => zustandJSONStorage),
		version: 1,
	})
);

/** True the first time a twig's offer shows on this device; it's then noted. */
export function firstOfferShown(twigId: string): boolean {
	const { ids } = useOffersShown.getState();
	if (ids.includes(twigId)) {
		return false;
	}
	useOffersShown.setState({ ids: [...ids, twigId].slice(-KEEP) });
	return true;
}
