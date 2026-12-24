import { describe, expect, it } from "vitest";
import { planView, plusPlanFrom, unpricedProduct } from "./plan-model";

const PACKAGES = [
	{
		packageType: "ANNUAL",
		product: { identifier: "xolace_plus_annual", priceString: "$39.99" },
	},
	{
		packageType: "MONTHLY",
		product: { identifier: "xolace_plus_monthly", priceString: "$4.99" },
	},
];

describe("plusPlanFrom: the Plus plan RevenueCat describes", () => {
	it("finds the plan's period and price in the offering", () => {
		expect(
			plusPlanFrom(
				{
					expirationDate: "2027-03-03T10:00:00Z",
					productIdentifier: "xolace_plus_annual",
					willRenew: true,
				},
				PACKAGES,
				"UTC"
			)
		).toEqual({
			period: "annual",
			price: "$39.99",
			renewsOn: "2027-03-03",
			willRenew: true,
		});
	});

	it("a plan the offering doesn't sell has no price or period", () => {
		expect(
			plusPlanFrom(
				{
					expirationDate: null,
					productIdentifier: "promo_lifetime",
					willRenew: false,
				},
				PACKAGES,
				"UTC"
			)
		).toEqual({
			period: null,
			price: null,
			renewsOn: null,
			willRenew: false,
		});
	});
});

describe("a Plus plan the current offering doesn't sell", () => {
	const on = (productIdentifier: string) => ({
		expirationDate: null,
		productIdentifier,
		willRenew: true,
	});

	it("reads nothing from the store without an entitlement, or for a grant", () => {
		expect(unpricedProduct(null, [])).toBeNull();
		expect(unpricedProduct(on("rc_promo_xolace-plus_monthly"), [])).toBeNull();
	});
});

describe("planView: the Xolace+ section (#970)", () => {
	it("Plus with nothing known about the plan is still Plus", () => {
		expect(planView("plus", null)).toMatchObject({
			kind: "plus",
			price: null,
			renewal: null,
		});
	});

	describe("Google plans that share one product (#976 review)", () => {
		const GOOGLE = [
			{
				packageType: "MONTHLY",
				product: { identifier: "xolace_plus:monthly", priceString: "$4.99" },
			},
			{
				packageType: "ANNUAL",
				product: { identifier: "xolace_plus:annual", priceString: "$49.99" },
			},
		];
		const on = (productIdentifier: string) => ({
			expirationDate: null,
			productIdentifier,
			willRenew: true,
		});

		it("takes the package that matches the entitlement exactly", () => {
			expect(
				plusPlanFrom(on("xolace_plus:annual"), GOOGLE, "UTC")
			).toMatchObject({ period: "annual", price: "$49.99" });
			expect(
				plusPlanFrom(on("xolace_plus:monthly"), GOOGLE, "UTC")
			).toMatchObject({ period: "monthly", price: "$4.99" });
		});
	});
});
