import type { CustomerInfo, PurchasesOfferings } from "react-native-purchases";

interface StartSdk {
	configure: () => void;
	getCustomerInfo: () => Promise<CustomerInfo>;
	getOfferings: () => Promise<PurchasesOfferings>;
}

interface RevenueCatStart {
	configured: boolean;
	customerInfo: CustomerInfo | null;
	errors: unknown[];
	offerings: PurchasesOfferings | null;
}

export async function startRevenueCat(sdk: StartSdk): Promise<RevenueCatStart> {
	try {
		sdk.configure();
	} catch (error) {
		return {
			configured: false,
			customerInfo: null,
			errors: [error],
			offerings: null,
		};
	}
	const [info, offerings] = await Promise.allSettled([
		sdk.getCustomerInfo(),
		sdk.getOfferings(),
	]);
	return {
		configured: true,
		customerInfo: info.status === "fulfilled" ? info.value : null,
		errors: [info, offerings].flatMap((r) =>
			r.status === "rejected" ? [r.reason] : []
		),
		offerings: offerings.status === "fulfilled" ? offerings.value : null,
	};
}
