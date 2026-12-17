import { CREDIT_PACKS, TALK_CREDITS_PER_MINUTE } from "@xolace/backend/shared";
import type {
	PurchasesOfferings,
	PurchasesPackage,
} from "react-native-purchases";

/** The RevenueCat offering that sells credit packs, apart from Plus's (#968). */
const CREDITS_OFFERING = "credits";

/** A credit pack for sale: its credits, the talk minutes they buy, the store's price. */
export interface CreditPack {
	credits: number;
	id: string;
	minutes: number;
	pkg: PurchasesPackage;
	/** Localized by the store, e.g. "$0.99". */
	price: string;
}

/** A credit pack as a seller shows it: no store package. */
export type PackForSale = Omit<CreditPack, "pkg">;

/**
 * The packs the `credits` offering sells, smallest first. Empty until that
 * offering exists (#972 creates it): the sheet then shows no packs, and no
 * error. Only the server's catalogue is offered (`CREDIT_PACKS`): a product
 * it doesn't grant is left out, so it can't be bought for nothing.
 */
export function creditPacksFrom(
	offerings: PurchasesOfferings | null
): CreditPack[] {
	const packages = offerings?.all[CREDITS_OFFERING]?.availablePackages ?? [];
	return packages
		.flatMap((pkg) => {
			const id = pkg.product.identifier;
			const credits = Object.hasOwn(CREDIT_PACKS, id) ? CREDIT_PACKS[id] : 0;
			return credits
				? [
						{
							credits,
							id,
							minutes: Math.floor(credits / TALK_CREDITS_PER_MINUTE),
							pkg,
							price: pkg.product.priceString,
						},
					]
				: [];
		})
		.sort((a, b) => a.credits - b.credits);
}
