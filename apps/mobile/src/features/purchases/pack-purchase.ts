import type { PurchasesPackage } from "react-native-purchases";
import { logInIfNeeded } from "./revenuecat-identity";

type PackSdk = {
	getAppUserID: () => Promise<string>;
	logIn: (appUserId: string) => Promise<unknown>;
	purchasePackage: (pkg: PurchasesPackage) => Promise<unknown>;
};

export type PackPurchaseResult = "bought" | "cancelled" | "failed";

/**
 * Where a pack was sold from, when the purchase events should say (#1011):
 * the sheet a piece short of credits opens. Talk's and Plus & credits' sales
 * send none, as before.
 */
export type PackSurface = "piece_composer";

const cancelled = (error: unknown) =>
	typeof error === "object" &&
	error !== null &&
	"userCancelled" in error &&
	error.userCancelled === true;

/**
 * Buys a credit pack as `appUserId`, the signed-in user's profile id (#968),
 * or a gift (#1024): both are one-time purchases. Without an id it doesn't
 * buy: a purchase on an anonymous RevenueCat id couldn't be claimed or
 * recorded for this account.
 */
export async function purchasePack(
	sdk: PackSdk,
	appUserId: string | null,
	pkg: PurchasesPackage
): Promise<PackPurchaseResult> {
	if (!appUserId) {
		return "failed";
	}
	try {
		await logInIfNeeded(sdk, appUserId);
		await sdk.purchasePackage(pkg);
		return "bought";
	} catch (error) {
		if (cancelled(error)) {
			return "cancelled";
		}
		console.error("[RevenueCat] pack purchase failed:", error);
		return "failed";
	}
}
