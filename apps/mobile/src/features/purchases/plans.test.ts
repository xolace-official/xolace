import type { PurchasesPackage } from "react-native-purchases";
import { describe, expect, it } from "vitest";
import {
	PLAN_CTA,
	type Plans,
	planNote,
	planPrice,
} from "@/features/purchases/plans";

const OFFER_WORDS = /free|trial|week|off|%/i;

const pkg = (product: Record<string, unknown>) =>
	({
		product: {
			defaultOption: null,
			introPrice: null,
			...product,
		},
	}) as unknown as PurchasesPackage;

const yearlyWithWeek = pkg({
	introPrice: { period: "P1W", price: 0 },
	price: 49.99,
	priceString: "$49.99",
});
const yearlyPlain = pkg({ price: 49.99, priceString: "$49.99" });
const monthlyPlain = pkg({ price: 9.99, priceString: "$9.99" });
const monthlyDiscounted = pkg({
	introPrice: { cycles: 3, period: "P1M", price: 5.99, priceString: "$5.99" },
	price: 9.99,
	priceString: "$9.99",
});

const plans = (
	annual: PurchasesPackage | null,
	monthly: PurchasesPackage | null,
	eligible = true
): Plans => ({
	annual: { eligible, pkg: annual },
	monthly: { eligible, pkg: monthly },
});

describe("PLAN_CTA", () => {
	it("never sells the trial or a discount (App Review 3.1.2(c))", () => {
		expect(PLAN_CTA).not.toMatch(OFFER_WORDS);
	});
});

describe("planPrice", () => {
	it("is the billed amount, whatever the offer", () => {
		expect(planPrice("annual", plans(yearlyWithWeek, monthlyDiscounted))).toBe(
			"$49.99/yr"
		);
		expect(planPrice("monthly", plans(yearlyPlain, monthlyDiscounted))).toBe(
			"$9.99/mo"
		);
	});
});

describe("planNote", () => {
	const yearlyWeekPerMonth = pkg({
		introPrice: { period: "P1W", price: 0 },
		price: 59.99,
		pricePerMonthString: "$5.00",
		priceString: "$59.99",
	});

	it("never claims a week someone already spent", () => {
		expect(
			planNote("annual", plans(yearlyWeekPerMonth, monthlyPlain, false))
		).toBe("$5.00/mo");
	});
});
