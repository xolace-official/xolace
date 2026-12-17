import type { PackForSale } from "@/features/purchases/credit-packs";
import {
	isBusy,
	isBuying,
	type PackPurchase,
	type PackStatus,
	packStatus,
} from "@/features/purchases/pack-purchase-model";
import { PLUS_CREDITS_COPY as C } from "../copy";

export interface PackOffer {
	id: string;
	line: string;
	pending: boolean;
	/** The store's price, or "Buying…" while its store sheet is up. */
	price: string;
	title: string;
}

export interface PacksView {
	/** A purchase under way: no pack can be bought. */
	busy: boolean;
	offers: readonly PackOffer[];
	/** After the store said bought; never reads as an error. */
	status: PackStatus | null;
}

/**
 * The credit packs, bought as on the "More talk time" sheet (#968): each
 * pack, and once one is bought, how it's going. While it processes that
 * status stands in for the offers; once it has arrived or is on its way
 * they come back beside it, since this screen stays open (the pending
 * target keeps a second pack's arrival its own). No section at all while
 * nothing is for sale (until #972 creates the offering), and no error.
 */
export function packsView(
	packs: readonly PackForSale[],
	purchase: PackPurchase
): PacksView | null {
	const status = packStatus(purchase, packs, "credits");
	if (!status && packs.length === 0) {
		return null;
	}
	const pending = (id: string) => isBuying(purchase, id);
	return {
		busy: isBusy(purchase),
		offers:
			status && isBusy(purchase)
				? []
				: packs.map((p) => ({
						id: p.id,
						line: C.packs.line(p.credits),
						pending: pending(p.id),
						price: pending(p.id) ? C.packs.buying : p.price,
						title: C.packs.offer(p.credits),
					})),
		status,
	};
}
