import type { PurchasesPackage } from "react-native-purchases";
import { logInIfNeeded } from "./revenuecat-identity";

interface PackSdk {
	getAppUserID: () => Promise<string>;
	logIn: (appUserId: string) => Promise<unknown>;
	purchasePackage: (pkg: PurchasesPackage) => Promise<unknown>;
}

/**
 * `pending`: the store took the purchase and hasn't charged yet (iOS Ask to
 * Buy, a Play pending payment). It can still complete, so it is never a
 * failure: buying again would charge twice.
 */
export type PackPurchaseResult = "bought" | "pending" | "cancelled" | "failed";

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

/** `PURCHASES_ERROR_CODE.PAYMENT_PENDING_ERROR`; the enum itself loads the native module. */
const PAYMENT_PENDING = "20";

const pending = (error: unknown) =>
	typeof error === "object" &&
	error !== null &&
	"code" in error &&
	String(error.code) === PAYMENT_PENDING;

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
		if (pending(error)) {
			return "pending";
		}
		console.error("[RevenueCat] pack purchase failed:", error);
		return "failed";
	}
}
