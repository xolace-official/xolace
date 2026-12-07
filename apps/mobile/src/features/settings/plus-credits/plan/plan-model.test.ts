import { describe, expect, it } from "vitest";
import {
	localDate,
	planView,
	plusPackages,
	plusPlanFrom,
	unpricedProduct,
} from "./plan-model";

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

describe("a Plus plan the current offering doesn't sell", () => {
	const on = (productIdentifier: string) => ({
		expirationDate: null,
		productIdentifier,
		willRenew: true,
	});
	const PROMO = {
		packageType: "ANNUAL",
		product: { identifier: "xolace_plus_annual_promo", priceString: "$19.99" },
	};
	const OFFERINGS = {
		all: {
			default: { availablePackages: PACKAGES },
			promo: { availablePackages: [PROMO] },
		},
		current: { availablePackages: PACKAGES },
	};
	const RETIRED = {
		identifier: "xolace_plus_quarterly",
		priceString: "$11.99",
		subscriptionPeriod: "P1Y",
	};

	it("is priced from another offering that sells it", () => {
		const packages = plusPackages(OFFERINGS);
		expect(
			plusPlanFrom(on("xolace_plus_annual_promo"), packages, "UTC")
		).toMatchObject({ period: "annual", price: "$19.99" });
		expect(
			unpricedProduct(on("xolace_plus_annual_promo"), packages)
		).toBeNull();
	});

	it("counts a product two offerings share once, so it still names a plan", () => {
		const packages = plusPackages(OFFERINGS);
		expect(packages).toHaveLength(3);
		expect(
			plusPlanFrom(on("xolace_plus_monthly:monthly"), packages, "UTC")
		).toMatchObject({ period: "monthly", price: "$4.99" });
	});

	it("a retired plan no offering sells is read from the store, by its product", () => {
		const packages = plusPackages(OFFERINGS);
		expect(unpricedProduct(on("xolace_plus_quarterly:base"), packages)).toBe(
			"xolace_plus_quarterly"
		);
		expect(
			plusPlanFrom(
				on("xolace_plus_quarterly:base"),
				plusPackages(OFFERINGS, [RETIRED]),
				"UTC"
			)
		).toMatchObject({ period: "annual", price: "$11.99" });
	});

	it("reads nothing from the store without an entitlement, or for a grant", () => {
		expect(unpricedProduct(null, [])).toBeNull();
		expect(unpricedProduct(on("rc_promo_xolace-plus_monthly"), [])).toBeNull();
	});

	it("has no offerings yet: no packages", () => {
		expect(plusPackages(null)).toEqual([]);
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
			line: "1,800 credits every month for talks and pieces, plus everything else",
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

describe("planView: gifted months of Xolace+ waiting (#1029)", () => {
	const ENDING = {
		period: null,
		price: null,
		renewsOn: "2027-01-07",
		willRenew: false,
	};

	it("shows nothing when none waits", () => {
		expect(planView("plus", ENDING, 0)).not.toHaveProperty("waiting");
		expect(planView("free", null, 0)).not.toHaveProperty("waiting");
	});

	it("says when a waiting month starts: after Xolace+ ends", () => {
		expect(planView("plus", ENDING, 1)).toMatchObject({
			waiting: {
				line: "Starts after 7 January 2027",
				title: "Xolace+ month waiting",
			},
		});
		expect(planView("plus", { ...ENDING, willRenew: true }, 2)).toMatchObject({
			waiting: {
				line: "The first starts when your current Xolace+ ends",
				title: "2 Xolace+ months waiting",
			},
		});
	});

	it("says it starts soon in the gap after Xolace+ ended", () => {
		expect(planView("free", null, 1)).toMatchObject({
			kind: "free",
			waiting: { line: "Starts soon", title: "Xolace+ month waiting" },
		});
	});

	it("shows nothing while Plus status loads", () => {
		expect(planView("loading", null, 1)).toEqual({ kind: "loading" });
	});
});
