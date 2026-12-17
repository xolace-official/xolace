import type { PurchasesPackage } from "react-native-purchases";
import { describe, expect, it, vi } from "vitest";
import { purchasePack } from "./pack-purchase";

const PKG = {
	product: { identifier: "xolace_credits_240" },
} as unknown as PurchasesPackage;

const sdk = (purchase: () => Promise<unknown>, current = "profile_1") => ({
	getAppUserID: vi.fn(async () => current),
	logIn: vi.fn(async () => ({})),
	purchasePackage: vi.fn(purchase),
});

describe("buying a credit pack from the store (#968)", () => {
	it("buys as the signed-in user's app user id", async () => {
		const store = sdk(async () => ({ customerInfo: {} }), "$RCAnonymousID:x");
		expect(await purchasePack(store, "profile_1", PKG)).toBe("bought");
		expect(store.logIn).toHaveBeenCalledWith("profile_1");
		expect(store.purchasePackage).toHaveBeenCalledWith(PKG);
	});

	it("never buys without an app user id: the credits couldn't be claimed", async () => {
		const store = sdk(async () => ({ customerInfo: {} }));
		expect(await purchasePack(store, null, PKG)).toBe("failed");
		expect(store.purchasePackage).not.toHaveBeenCalled();
	});

	it("a cancel is its own outcome, not a failure", async () => {
		const store = sdk(() =>
			Promise.reject(
				Object.assign(new Error("cancelled"), { userCancelled: true })
			)
		);
		expect(await purchasePack(store, "profile_1", PKG)).toBe("cancelled");
	});

	it("a payment the store hasn't charged yet is pending, not a failure", async () => {
		const store = sdk(() =>
			Promise.reject(
				Object.assign(new Error("payment pending"), { code: "20" })
			)
		);
		expect(await purchasePack(store, "profile_1", PKG)).toBe("pending");
	});

	it("a store error is a failure", async () => {
		const store = sdk(() => Promise.reject(new Error("store down")));
		expect(await purchasePack(store, "profile_1", PKG)).toBe("failed");
	});
});
