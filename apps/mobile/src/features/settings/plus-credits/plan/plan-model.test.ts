import { describe, expect, it } from "vitest";
import { localDate, planView, plusPlanFrom } from "./plan-model";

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

	it("matches Google's product:base-plan ids either way round", () => {
		const plan = plusPlanFrom(
			{
				expirationDate: null,
				productIdentifier: "xolace_plus_monthly:monthly",
				willRenew: true,
			},
			PACKAGES,
			"UTC"
		);
		expect(plan).toMatchObject({ period: "monthly", price: "$4.99" });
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

	it("no active entitlement, no plan", () => {
		expect(plusPlanFrom(null, PACKAGES, "UTC")).toBeNull();
	});
});

describe("localDate", () => {
	it("is the day in the given timezone", () => {
		expect(localDate("2027-03-03T02:00:00Z", "America/New_York")).toBe(
			"2027-03-02"
		);
	});
});

describe("planView: the Xolace+ section (#970)", () => {
	it("is neutral while Plus status loads: nothing locked, nothing offered", () => {
		expect(planView("loading", null)).toEqual({ kind: "loading" });
	});

	it("a free user gets the way into the paywall", () => {
		expect(planView("free", null)).toEqual({
			kind: "free",
			line: "30 talk minutes every month, plus everything else",
			title: "Get Xolace+",
		});
	});

	it("a Plus user sees the plan, price and renewal date", () => {
		expect(
			planView("plus", {
				period: "annual",
				price: "$39.99",
				renewsOn: "2027-03-03",
				willRenew: true,
			})
		).toEqual({
			kind: "plus",
			price: "$39.99/yr",
			renewal: "Renews on 3 March 2027",
			title: "Xolace+ yearly",
		});
	});

	it("a cancelled plan says when it ends", () => {
		expect(
			planView("plus", {
				period: "monthly",
				price: "$4.99",
				renewsOn: "2026-12-20",
				willRenew: false,
			})
		).toMatchObject({ price: "$4.99/mo", renewal: "Ends on 20 December 2026" });
	});

	it("Plus with nothing known about the plan is still Plus", () => {
		expect(planView("plus", null)).toEqual({
			kind: "plus",
			price: null,
			renewal: null,
			title: "Xolace+",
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

		it("names no plan when the product alone could be either", () => {
			expect(plusPlanFrom(on("xolace_plus"), GOOGLE, "UTC")).toMatchObject({
				period: null,
				price: null,
			});
		});
	});
});
