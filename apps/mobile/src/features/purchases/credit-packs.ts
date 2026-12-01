import { TALK_CREDITS_PER_MINUTE } from "@xolace/backend/shared";
import type {
	PurchasesOfferings,
	PurchasesPackage,
} from "react-native-purchases";

/** The RevenueCat offering that sells credit packs, apart from Plus's (#968). */
const CREDITS_OFFERING = "credits";

/** A pack's product id names its credits, never its price (#965). */
const PACK_PRODUCT = /^xolace_credits_(\d+)$/;

/** A credit pack for sale: its credits, the talk minutes they buy, the store's price. */
export type CreditPack = {
	id: string;
	credits: number;
	minutes: number;
	/** Localized by the store, e.g. "$0.99". */
	price: string;
	pkg: PurchasesPackage;
};

/**
 * The packs the `credits` offering sells, smallest first. Empty until that
 * offering exists (#972 creates it): the sheet then shows no packs, and no
 * error. A product that doesn't name its credits is left out.
 */
export function creditPacksFrom(
	offerings: PurchasesOfferings | null
): CreditPack[] {
	const packages = offerings?.all[CREDITS_OFFERING]?.availablePackages ?? [];
	return packages
		.flatMap((pkg) => {
			const credits = Number(
				PACK_PRODUCT.exec(pkg.product.identifier)?.[1] ?? 0
			);
			return credits > 0
				? [
						{
							credits,
							id: pkg.product.identifier,
							minutes: Math.floor(credits / TALK_CREDITS_PER_MINUTE),
							pkg,
							price: pkg.product.priceString,
						},
					]
				: [];
		})
		.sort((a, b) => a.credits - b.credits);
}
