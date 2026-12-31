import { api } from "@xolace/backend/convex/_generated/api";
import { useConvexAuth, useQuery } from "convex/react";
import { usePostHog } from "posthog-react-native";
import {
	createContext,
	use,
	useCallback,
	useEffect,
	useMemo,
	useState,
} from "react";
import { Platform } from "react-native";
import Purchases, {
	type CustomerInfo,
	LOG_LEVEL,
	type PurchasesOfferings,
	type PurchasesPackage,
} from "react-native-purchases";
import { toast } from "@/components/shared/toast";
import { appConfig } from "@/config/app";
import { trackGiftPurchase } from "@/lib/gift-analytics";
import { playAffirmativePress } from "@/lib/haptics";
import { useLaunchStep } from "@/lib/launch-steps";
import { useAppStore } from "@/store/store";
import {
	type PackPurchaseResult,
	type PackSurface,
	purchasePack,
} from "./pack-purchase";
import { logInIfNeeded } from "./revenuecat-identity";
import { startRevenueCat } from "./revenuecat-start";

/** A switch flipped by hand: read as the boolean it is, not today's `true`. */
const PAYMENTS: boolean = appConfig.features.payments;

function hasActiveEntitlement(customerInfo: CustomerInfo | null): boolean {
	if (!customerInfo) {
		return false;
	}
	return appConfig.monetization.entitlements.some(
		(id) => customerInfo.entitlements.active[id] !== undefined
	);
}

function getApiKey(): string {
	const keys = __DEV__
		? appConfig.monetization.revenueCatApiKeyTestStore
		: appConfig.monetization.revenueCatApiKey;
	return Platform.OS === "ios" ? keys.ios : keys.android;
}

/** Without payments or a key nothing is ever read, so nothing is loading. */
const CAN_START = PAYMENTS && getApiKey() !== "";

interface RevenueCatContextType {
	/**
	 * Buys a gift for someone else (#1024): a one-time purchase like a pack,
	 * which the server records as a gift, never as the buyer's credits. Says
	 * nothing itself: the caller shows the outcome.
	 */
	buyGift: (pkg: PurchasesPackage) => Promise<PackPurchaseResult>;
	/**
	 * Buys a credit pack (#968). Says nothing itself: the caller shows the
	 * outcome. `surface`: where it was sold from, when that's a piece (#1011).
	 */
	buyPack: (
		pkg: PurchasesPackage,
		surface?: PackSurface
	) => Promise<PackPurchaseResult>;
	customerInfo: CustomerInfo | null;
	/** The first read of `customerInfo` is out: Plus isn't known from the store yet. */
	customerLoading: boolean;
	isProUser: boolean;
	offerings: PurchasesOfferings | null;
	/** The first read of `offerings` is out. It can outlast `customerLoading`. */
	offeringsLoading: boolean;
	purchase: (pkg: PurchasesPackage, surface?: string) => Promise<boolean>;
	/**
	 * Reads the customer from RevenueCat again, past the SDK's cache: for
	 * Plus the server granted (a claimed month of Plus, #1028), which no
	 * store purchase on this device announces.
	 */
	refreshCustomerInfo: () => Promise<void>;
	refreshOfferings: () => Promise<boolean>;
	restorePurchases: () => Promise<boolean>;
}

const RevenueCatContext = createContext<RevenueCatContextType>({
	buyGift: () => Promise.resolve("failed"),
	buyPack: () => Promise.resolve("failed"),
	customerInfo: null,
	customerLoading: true,
	isProUser: false,
	offerings: null,
	offeringsLoading: true,
	purchase: () => Promise.resolve(false),
	refreshCustomerInfo: () => Promise.resolve(),
	refreshOfferings: () => Promise.resolve(false),
	restorePurchases: () => Promise.resolve(false),
});

export function useRevenueCat() {
	return use(RevenueCatContext);
}

export function RevenueCatProvider({
	children,
}: {
	children: React.ReactNode;
}) {
	const posthog = usePostHog();
	const { isAuthenticated, isLoading: isAuthLoading } = useConvexAuth();
	const accountPending = useAppStore((s) => s.accountPending);
	const entitlement = useQuery(
		api.premium.getEntitlement,
		isAuthenticated && !accountPending ? {} : "skip"
	);
	const appUserId = entitlement?.appUserId ?? null;

	const [customerInfo, setCustomerInfo] = useState<CustomerInfo | null>(null);
	const [offerings, setOfferings] = useState<PurchasesOfferings | null>(null);
	const [customerLoading, setCustomerLoading] = useState(CAN_START);
	const [offeringsLoading, setOfferingsLoading] = useState(CAN_START);
	const [configured, setConfigured] = useState(false);

	useLaunchStep("store_customer", !customerLoading);

	const isProUser = PAYMENTS
		? hasActiveEntitlement(customerInfo)
		: appConfig.devIsPlus;

	// biome-ignore lint/plugin/no-unreasoned-effect: configures the RevenueCat SDK and its customer-info listener.
	useEffect(() => {
		if (!PAYMENTS) {
			return;
		}

		if (!getApiKey()) {
			console.warn(
				"[RevenueCat] no API key for this build — set extra.revenueCat keys or flip appConfig.features.payments to false."
			);
			return;
		}

		let cancelled = false;
		const start = startRevenueCat({
			configure: () => {
				if (__DEV__) {
					Purchases.setLogLevel(LOG_LEVEL.VERBOSE);
				}
				Purchases.configure({ apiKey: getApiKey() });
			},
			getCustomerInfo: () => Purchases.getCustomerInfo(),
			getOfferings: () => Purchases.getOfferings(),
			onError: (error) => console.error("[RevenueCat] init failed:", error),
		});
		start.customerInfo.then((info) => {
			if (cancelled) {
				return;
			}
			if (info) {
				setCustomerInfo(info);
			}
			// Only now, so the login's customer is never overwritten by this first read.
			setConfigured(start.configured);
			setCustomerLoading(false);
		});
		start.offerings.then((offers) => {
			if (cancelled) {
				return;
			}
			if (offers) {
				setOfferings(offers);
			}
			setOfferingsLoading(false);
		});

		const listener = (info: CustomerInfo) => setCustomerInfo(info);
		Purchases.addCustomerInfoUpdateListener(listener);
		return () => {
			cancelled = true;
			Purchases.removeCustomerInfoUpdateListener(listener);
		};
	}, []);

	// biome-ignore lint/plugin/no-unreasoned-effect: logs the Convex account into RevenueCat.
	useEffect(() => {
		if (!(configured && appUserId)) {
			return;
		}
		let cancelled = false;
		Purchases.logIn(appUserId)
			.then(({ customerInfo: info }) => {
				if (!cancelled) {
					setCustomerInfo(info);
				}
			})
			.catch((error) => console.error("[RevenueCat] logIn failed:", error));
		return () => {
			cancelled = true;
		};
	}, [configured, appUserId]);

	// biome-ignore lint/plugin/no-unreasoned-effect: logs RevenueCat out when the account signs out.
	useEffect(() => {
		if (!configured || isAuthLoading || isAuthenticated) {
			return;
		}
		let cancelled = false;
		Purchases.isAnonymous()
			.then((anonymous) => {
				if (anonymous || cancelled) {
					return null;
				}
				return Purchases.logOut();
			})
			.then((info) => {
				if (info && !cancelled) {
					setCustomerInfo(info);
				}
			})
			.catch((error) => console.error("[RevenueCat] logOut failed:", error));
		return () => {
			cancelled = true;
		};
	}, [configured, isAuthLoading, isAuthenticated]);

	const purchase = useCallback(
		async (pkg: PurchasesPackage, rawSurface?: string): Promise<boolean> => {
			const surface = rawSurface ?? null;
			posthog.capture("purchase_started", { package: pkg.identifier, surface });
			try {
				await logInIfNeeded(Purchases, appUserId);
				const { customerInfo: info } = await Purchases.purchasePackage(pkg);
				setCustomerInfo(info);

				if (hasActiveEntitlement(info)) {
					posthog.capture("purchase_completed", {
						package: pkg.identifier,
						surface,
					});
					playAffirmativePress();
					toast("Welcome to Xolace+", { description: "It's yours now." });
					return true;
				}
				return false;
			} catch (caught) {
				const error = caught as {
					userCancelled?: boolean;
					code?: string;
				} | null;
				if (error?.userCancelled) {
					posthog.capture("purchase_failed", {
						package: pkg.identifier,
						surface,
						userCancelled: true,
					});
					return false;
				}
				posthog.capture("purchase_failed", {
					errorCode: error?.code ?? null,
					package: pkg.identifier,
					surface,
				});
				console.error("[RevenueCat] purchase failed:", error);
				toast("Purchase didn't go through", {
					description: "Please try again.",
					variant: "danger",
				});
				return false;
			}
		},
		[posthog, appUserId]
	);

	const buyPack = useCallback(
		async (
			pkg: PurchasesPackage,
			surface?: PackSurface
		): Promise<PackPurchaseResult> => {
			const props = {
				product: pkg.product.identifier,
				...(surface && { surface }),
			};
			posthog.capture("pack_purchase_started", props);
			const result = await purchasePack(Purchases, appUserId, pkg);
			posthog.capture(`pack_purchase_${result}`, props);
			return result;
		},
		[posthog, appUserId]
	);

	const buyGift = useCallback(
		async (pkg: PurchasesPackage): Promise<PackPurchaseResult> => {
			const product = pkg.product.identifier;
			trackGiftPurchase(posthog, "started", product);
			const result = await purchasePack(Purchases, appUserId, pkg);
			trackGiftPurchase(posthog, result, product);
			return result;
		},
		[posthog, appUserId]
	);

	const refreshOfferings = useCallback(async (): Promise<boolean> => {
		if (!(PAYMENTS && getApiKey())) {
			return false;
		}
		try {
			const offers = await Purchases.getOfferings();
			setOfferings(offers);
			return (offers.current?.availablePackages.length ?? 0) > 0;
		} catch (error) {
			console.error("[RevenueCat] offerings refresh failed:", error);
			return false;
		}
	}, []);

	const refreshCustomerInfo = useCallback(async (): Promise<void> => {
		try {
			await Purchases.invalidateCustomerInfoCache();
			setCustomerInfo(await Purchases.getCustomerInfo());
		} catch (error) {
			console.error("[RevenueCat] customer refresh failed:", error);
		}
	}, []);

	const restorePurchases = useCallback(async (): Promise<boolean> => {
		try {
			const info = await Purchases.restorePurchases();
			setCustomerInfo(info);

			if (hasActiveEntitlement(info)) {
				playAffirmativePress();
				toast("Purchases restored");
				return true;
			}
			toast("No active purchases found");
			return false;
		} catch (error) {
			console.error("[RevenueCat] restore failed:", error);
			toast("Restore failed", {
				description: "Please try again.",
				variant: "danger",
			});
			return false;
		}
	}, []);

	const value = useMemo(
		() => ({
			buyGift,
			buyPack,
			customerInfo,
			customerLoading,
			isProUser,
			offerings,
			offeringsLoading,
			purchase,
			refreshCustomerInfo,
			refreshOfferings,
			restorePurchases,
		}),
		[
			buyGift,
			buyPack,
			customerInfo,
			customerLoading,
			offerings,
			offeringsLoading,
			isProUser,
			purchase,
			refreshCustomerInfo,
			restorePurchases,
			refreshOfferings,
		]
	);

	return <RevenueCatContext value={value}>{children}</RevenueCatContext>;
}
