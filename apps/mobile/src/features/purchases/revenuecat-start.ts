import type { CustomerInfo, PurchasesOfferings } from "react-native-purchases";

interface StartSdk {
	configure: () => void;
	getCustomerInfo: () => Promise<CustomerInfo>;
	getOfferings: () => Promise<PurchasesOfferings>;
	onError: (error: unknown) => void;
}

/** Neither read rejects: one that fails is reported and answers null. */
interface RevenueCatStart {
	configured: boolean;
	customerInfo: Promise<CustomerInfo | null>;
	offerings: Promise<PurchasesOfferings | null>;
}

/**
 * Starts both reads at once and hands them back apart: who has Plus, which Today waits for at
 * launch, must not wait for the store's products.
 */
export function startRevenueCat(sdk: StartSdk): RevenueCatStart {
	const orNull = (error: unknown) => {
		sdk.onError(error);
		return null;
	};
	try {
		sdk.configure();
	} catch (error) {
		orNull(error);
		return {
			configured: false,
			customerInfo: Promise.resolve(null),
			offerings: Promise.resolve(null),
		};
	}
	return {
		configured: true,
		customerInfo: sdk.getCustomerInfo().catch(orNull),
		offerings: sdk.getOfferings().catch(orNull),
	};
}
