import type { CustomerInfo, PurchasesOfferings } from "react-native-purchases";
import { describe, expect, it } from "vitest";
import { startRevenueCat } from "@/features/purchases/revenuecat-start";

const info = {
	originalAppUserId: "$RCAnonymousID:a",
} as unknown as CustomerInfo;
const offerings = { all: {}, current: null } as unknown as PurchasesOfferings;
const offline = new Error("network unavailable");

const sdk = (
	overrides: Partial<Parameters<typeof startRevenueCat>[0]> = {}
) => ({
	configure: () => undefined,
	getCustomerInfo: () => Promise.resolve(info),
	getOfferings: () => Promise.resolve(offerings),
	onError: () => undefined,
	...overrides,
});

describe("startRevenueCat", () => {
	it("stays configured when offerings fail, so the user still gets logged in", async () => {
		const errors: unknown[] = [];
		const start = startRevenueCat(
			sdk({
				getOfferings: () => Promise.reject(offline),
				onError: (error) => errors.push(error),
			})
		);
		expect(start.configured).toBe(true);
		expect(await start.customerInfo).toBe(info);
		expect(await start.offerings).toBeNull();
		expect(errors).toEqual([offline]);
	});

	it("answers who the customer is while the offerings are still loading", async () => {
		const start = startRevenueCat(
			sdk({ getOfferings: () => new Promise(() => undefined) })
		);
		expect(await start.customerInfo).toBe(info);
	});
});
