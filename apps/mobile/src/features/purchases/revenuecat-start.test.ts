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
	...overrides,
});

describe("startRevenueCat", () => {
	it("stays configured when offerings fail, so the user still gets logged in", async () => {
		const start = await startRevenueCat(
			sdk({ getOfferings: () => Promise.reject(offline) })
		);
		expect(start).toEqual({
			configured: true,
			customerInfo: info,
			errors: [offline],
			offerings: null,
		});
	});
});
