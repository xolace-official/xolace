import type { PackForSale } from "@/features/purchases/credit-packs";
import {
	isBusy,
	isBuying,
	type PackPurchase,
	type PackStatus,
	packStatus,
} from "@/features/purchases/pack-purchase-model";
import { PLUS_CREDITS_COPY as C } from "../copy";

export type PackOffer = {
	id: string;
	title: string;
	line: string;
	/** The store's price, or "Buying…" while its store sheet is up. */
	price: string;
	pending: boolean;
};

export type PacksView = {
	offers: readonly PackOffer[];
	/** A purchase under way: no pack can be bought. */
	busy: boolean;
	/** After the store said bought; never reads as an error. */
	status: PackStatus | null;
};

/**
 * The credit packs, bought as on the "More talk time" sheet (#968): each
 * pack while none is being bought; once one is, only how it's going. No
 * section at all while nothing is for sale (until #972 creates the
 * offering), and no error.
 */
export function packsView(
	packs: readonly PackForSale[],
	purchase: PackPurchase
): PacksView | null {
	const status = packStatus(purchase, packs);
	if (!status && packs.length === 0) {
		return null;
	}
	const pending = (id: string) => isBuying(purchase, id);
	return {
		busy: isBusy(purchase),
		offers: status
			? []
			: packs.map((p) => ({
					id: p.id,
					line: C.packs.line(p.credits),
					pending: pending(p.id),
					price: pending(p.id) ? C.packs.buying : p.price,
					title: C.packs.offer(p.minutes),
				})),
		status,
	};
}
