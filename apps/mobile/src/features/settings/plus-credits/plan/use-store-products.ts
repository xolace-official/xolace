import { useEffect, useState } from "react";
import Purchases, { type PurchasesStoreProduct } from "react-native-purchases";

const NONE: PurchasesStoreProduct[] = [];

/**
 * The store's own products for one subscription id, for a Plus plan no
 * offering sells any more: its price isn't in the offerings, only in the
 * store. Empty for null, while it loads, and when the store has none or
 * can't be reached; the plan then shows without a price.
 */
export function useStoreProducts(productId: string | null) {
	const [read, setRead] = useState<{
		productId: string;
		products: PurchasesStoreProduct[];
	} | null>(null);

	// biome-ignore lint/plugin/no-unreasoned-effect: fetches this product's store details from RevenueCat.
	useEffect(() => {
		if (!productId) {
			return;
		}
		let cancelled = false;
		Purchases.getProducts([productId])
			.then((products) => {
				if (!cancelled) {
					setRead({ productId, products });
				}
			})
			.catch(() => undefined);
		return () => {
			cancelled = true;
		};
	}, [productId]);

	return read && read.productId === productId ? read.products : NONE;
}
