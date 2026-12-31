import { api } from "@xolace/backend/convex/_generated/api";
import type { Id } from "@xolace/backend/convex/_generated/dataModel";
import { useConvexAuth, useMutation } from "convex/react";
import { router, useNavigation } from "expo-router";
import { usePostHog } from "posthog-react-native";
import { useEffect, useRef, useState } from "react";
import type { PurchasesPackage } from "react-native-purchases";
import { appConfig } from "@/config/app";
import { hasFreeTrial } from "@/features/purchases/free-trial";
import { introOfferOf } from "@/features/purchases/intro-offer";
import type { PlanId } from "@/features/purchases/plans";
import { useRevenueCat } from "@/features/purchases/revenuecat-context";
import { useIntroEligibility } from "@/features/purchases/use-intro-eligibility";
import {
	type PaywallSurface,
	usePaywall,
} from "@/features/purchases/use-paywall";
import { usePlusEntitlement } from "@/features/purchases/use-plus-entitlement";
import { onceInFront } from "@/lib/age-ask";
import { HOUR_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { useStableQuery } from "@/lib/convex/use-stable-query";
import { PAYWALL } from "./copy";
import type { PaywallValue } from "./paywall-data";
import { planDetail } from "./paywall-plan-detail";
import {
	PAYWALL_SURFACE_FEATURE,
	PAYWALL_SURFACE_LINE,
} from "./paywall-surface-map";

export type PaywallExitReason = "purchased" | "dismissed";

export interface PaywallProps {
	companionName: string;
	/** May resolve `false` when the exit wasn't written, to keep the paywall open. */
	onExit?:
		| ((reason: PaywallExitReason) => void)
		| ((reason: PaywallExitReason) => Promise<boolean>);
	sessionId?: Id<"sessions">;
	surface?: PaywallSurface;
}

const priceOf = (pkg: PurchasesPackage | null, plan: PlanId) =>
	pkg
		? {
				detail: planDetail(plan, pkg.product),
				price: `${pkg.product.priceString}/${plan === "annual" ? "yr" : "mo"}`,
			}
		: PAYWALL.fallback[plan];

/** The paywall's data hook: the store, the entitlement, analytics and the exit. */
export function usePaywallScreen({
	surface,
	sessionId,
	onExit,
	companionName,
}: PaywallProps): PaywallValue {
	const posthog = usePostHog();
	const defaultClose = usePaywall((s) => s.close);
	const navigation = useNavigation();
	const closePaywall = onExit ?? (() => onceInFront(navigation, defaultClose));
	const {
		offerings,
		offeringsLoading: isLoading,
		purchase,
		refreshOfferings,
		restorePurchases,
	} = useRevenueCat();
	const { isPlus } = usePlusEntitlement();
	const requestKindling = useMutation(api.paths.requestKindling);
	const { isAuthenticated } = useConvexAuth();
	const now = useQueryNow(HOUR_MS);
	const summary = useStableQuery(
		api.profile.getSummary,
		isAuthenticated ? { now } : "skip"
	);
	const [selected, setSelected] = useState<PlanId>("annual");
	const [busy, setBusy] = useState(false);
	const [retrying, setRetrying] = useState(false);
	const exiting = useRef<boolean>(false);
	const [isExiting, setIsExiting] = useState(false);

	const annualPkg = offerings?.current?.annual ?? null;
	const monthlyPkg = offerings?.current?.monthly ?? null;
	const monthlyIntroEligible = useIntroEligibility(
		monthlyPkg?.product.identifier ?? null
	);
	const monthlyIntro = introOfferOf(monthlyPkg?.product, monthlyIntroEligible);
	const annualIntroEligible = useIntroEligibility(
		annualPkg?.product.identifier ?? null
	);

	// Payments live but nothing to sell. Never show a purchasable-looking CTA here
	// (App Review 2.1 "unresponsive button").
	const plansUnavailable =
		// biome-ignore lint/suspicious/noUnnecessaryConditions: payments is a feature flag (appConfig); the check keeps the payments-off build right.
		appConfig.features.payments && !annualPkg && !monthlyPkg;

	// biome-ignore lint/plugin/no-unreasoned-effect: asks RevenueCat for the offerings again when none came back.
	useEffect(() => {
		if (!plansUnavailable || isLoading) {
			return;
		}
		refreshOfferings();
	}, [plansUnavailable, isLoading, refreshOfferings]);

	const retry = () => {
		setRetrying(true);
		refreshOfferings().finally(() => setRetrying(false));
	};

	// biome-ignore lint/correctness/useExhaustiveDependencies: fire once on mount; summary is attribution detail, not a re-fire trigger.
	// biome-ignore lint/plugin/no-unreasoned-effect: tells PostHog the paywall opened.
	useEffect(() => {
		posthog.capture("paywall_opened", {
			session_count: summary?.sessionCount ?? null,
			surface: surface ?? null,
		});
	}, []);

	const selectedPkg = selected === "annual" ? annualPkg : monthlyPkg;

	const exit = (reason: PaywallExitReason) => {
		if (exiting.current) {
			return;
		}
		exiting.current = true;
		setIsExiting(true);
		Promise.resolve(closePaywall(reason)).then((written: unknown) => {
			if (written !== false) {
				return;
			}
			exiting.current = false;
			setIsExiting(false);
		});
	};

	// Fire and forget: Kindling is a bonus; a failed request doesn't undo the purchase.
	const requestKindlingQuietly = (id: NonNullable<typeof sessionId>) => {
		requestKindling({ sessionId: id }).catch(console.error);
	};

	const buy = () => {
		if (!selectedPkg) {
			return;
		}
		setBusy(true);
		purchase(selectedPkg, surface ?? undefined)
			.then((ok) => {
				if (!ok) {
					return;
				}
				if (sessionId) {
					requestKindlingQuietly(sessionId);
				}
				exit("purchased");
			})
			.finally(() => setBusy(false));
	};

	const dismiss = () => {
		posthog.capture("paywall_dismissed", {
			session_count: summary?.sessionCount ?? null,
			surface: surface ?? null,
		});
		if (onExit) {
			exit("dismissed");
		} else {
			defaultClose();
		}
	};

	const selectedEligible =
		selected === "annual" ? annualIntroEligible : monthlyIntroEligible;

	return {
		actions: {
			buy,
			dismiss,
			giveGift: () => router.push("/settings/gifts"),
			restore: restorePurchases,
			retry,
			select: setSelected,
		},
		state: {
			annual: priceOf(annualPkg, "annual"),
			busy,
			buyDisabled:
				busy ||
				isPlus ||
				// biome-ignore lint/suspicious/noUnnecessaryConditions: payments is a feature flag (appConfig); the check keeps the payments-off build right.
				(appConfig.features.payments && !selectedPkg),
			highlighted: surface ? PAYWALL_SURFACE_FEATURE[surface] : null,
			isExiting,
			line: surface
				? PAYWALL_SURFACE_LINE[surface]?.replace("{name}", companionName)
				: undefined,
			monthly: priceOf(monthlyPkg, "monthly"),
			monthlyIntro,
			plansUnavailable,
			retrying: retrying || isLoading,
			selected,
			trialAvailable: hasFreeTrial(selectedPkg, selectedEligible),
		},
	};
}
