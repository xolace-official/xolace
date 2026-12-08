import type { PurchasesStoreProduct } from "react-native-purchases";
import { describe, expect, it } from "vitest";
import { introOfferOf } from "@/features/purchases/intro-offer";

const product = (fields: Record<string, unknown>) =>
	({
		defaultOption: null,
		introPrice: null,
		price: 9.99,
		priceString: "$9.99",
		...fields,
	}) as unknown as PurchasesStoreProduct;

const appStoreIntro = product({
	introPrice: { cycles: 2, period: "P1M", price: 4.99, priceString: "$4.99" },
});

describe("introOfferOf", () => {
	it("skips a pay-up-front intro rather than calling it a monthly price", () => {
		const upfront = product({
			introPrice: { cycles: 1, period: "P3M", price: 5, priceString: "$5.00" },
		});
		const playUpfront = product({
			defaultOption: {
				introPhase: {
					billingCycleCount: 1,
					billingPeriod: { iso8601: "P3M" },
					price: { amountMicros: 5_000_000, formatted: "$5.00" },
				},
			},
		});
		expect(introOfferOf(upfront, true)).toBeNull();
		expect(introOfferOf(playUpfront, true)).toBeNull();
	});

	it("shows the plain price to someone who can't take the offer", () => {
		expect(introOfferOf(appStoreIntro, false)).toBeNull();
	});

	it("ignores a free trial, which is not a discount", () => {
		const trial = product({
			introPrice: { cycles: 1, period: "P1W", price: 0, priceString: "$0.00" },
		});
		expect(introOfferOf(trial, true)).toBeNull();
	});
});
