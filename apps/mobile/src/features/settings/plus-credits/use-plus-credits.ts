import { api } from "@xolace/backend/api";
import { useQuery } from "convex/react";
import { router } from "expo-router";
import type { CustomerInfo } from "react-native-purchases";
import RevenueCatUI from "react-native-purchases-ui";
import { appConfig } from "@/config/app";
import { useRevenueCat } from "@/features/purchases/revenuecat-context";
import { openStoreSubscriptions } from "@/features/purchases/store-subscriptions";
import { usePackSale } from "@/features/purchases/use-pack-sale";
import { usePaywall } from "@/features/purchases/use-paywall";
import { usePlusEntitlement } from "@/features/purchases/use-plus-entitlement";
import { useCredits } from "@/lib/credits/use-credits";
import { useSingleFlight } from "@/lib/use-single-flight";
import { activityView } from "./activity/activity-model";
import { packsView } from "./packs/packs-model";
import {
	planView,
	plusPackages,
	plusPlanFrom,
	unpricedProduct,
} from "./plan/plan-model";
import { useStoreProducts } from "./plan/use-store-products";
import type { PlusCredits } from "./plus-credits-data";
import { balanceView } from "./plus-credits-model";

/** The active Plus entitlement in RevenueCat's customer info, if any. */
function activePlus(customerInfo: CustomerInfo | null) {
	const active = customerInfo?.entitlements.active ?? {};
	const id = appConfig.monetization.entitlements.find((e) => active[e]);
	return id ? active[id] : null;
}

/**
 * "Plus & credits" (#970): the balance, Xolace+ (plan or paywall), credit
 * packs sold through the shared pack sale (its claims and pending targets
 * are the "More talk time" sheet's), and recent credit activity.
 */
export function usePlusCredits(): PlusCredits {
	const { status } = usePlusEntitlement();
	const { customerInfo, offerings, restorePurchases } = useRevenueCat();
	const credits = useCredits();
	const sale = usePackSale();
	const activity = useQuery(api.credits.activity.mine, {});
	// Gifted months of Xolace+ waiting for this one to end (#1029).
	const waiting = useQuery(api.gifts.plusMonth.waiting, {});
	const restoring = useSingleFlight();
	const entitlement = activePlus(customerInfo);
	// A plan no offering sells any more is priced from the store itself.
	const storeProducts = useStoreProducts(
		unpricedProduct(entitlement, plusPackages(offerings))
	);
	const plan = plusPlanFrom(
		entitlement,
		plusPackages(offerings, storeProducts)
	);
	return {
		actions: {
			buyPack: (packId) => {
				sale.buy(packId).catch(() => undefined);
			},
			manage: () => {
				// A build or store without the Customer Center falls back to the store's page.
				RevenueCatUI.presentCustomerCenter().catch(() =>
					openStoreSubscriptions(customerInfo?.managementURL ?? null)
				);
			},
			openPiece: (pieceId) =>
				router.push({
					params: { piece: pieceId },
					pathname: "/pieces/compose",
				}),
			openPlus: () => usePaywall.getState().open("plus_credits"),
			restore: () => {
				restoring
					.run(async () => {
						await restorePurchases();
					})
					.catch(() => undefined);
			},
		},
		state: {
			activity: activityView(activity),
			balance: balanceView(credits),
			packs: packsView(sale.packs, sale.purchase),
			plan: planView(status, plan, waiting?.length ?? 0),
			restoring: restoring.busy,
		},
	};
}
