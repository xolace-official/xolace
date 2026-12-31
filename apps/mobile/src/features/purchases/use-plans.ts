import { useEffect } from "react";
import { appConfig } from "@/config/app";
import type { Plans } from "@/features/purchases/plans";
import { useRevenueCat } from "@/features/purchases/revenuecat-context";
import { useIntroEligibility } from "@/features/purchases/use-intro-eligibility";

/** A switch flipped by hand: read as the boolean it is, not today's `true`. */
const PAYMENTS: boolean = appConfig.features.payments;

export function usePlans() {
	const {
		offerings,
		offeringsLoading: isLoading,
		purchase,
		refreshOfferings,
	} = useRevenueCat();
	const annual = offerings?.current?.annual ?? null;
	const monthly = offerings?.current?.monthly ?? null;
	const plans: Plans = {
		annual: {
			eligible: useIntroEligibility(annual?.product.identifier ?? null),
			pkg: annual,
		},
		monthly: {
			eligible: useIntroEligibility(monthly?.product.identifier ?? null),
			pkg: monthly,
		},
	};
	// Payments live but nothing to sell: never a purchasable-looking button (App Review 2.1).
	const unavailable = PAYMENTS && !annual && !monthly;

	// biome-ignore lint/plugin/no-unreasoned-effect: refetches RevenueCat offerings when none came back.
	useEffect(() => {
		if (unavailable && !isLoading) {
			refreshOfferings();
		}
	}, [unavailable, isLoading, refreshOfferings]);

	return { isLoading, plans, purchase, refreshOfferings, unavailable };
}
