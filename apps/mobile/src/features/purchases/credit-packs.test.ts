import type {
	PurchasesOfferings,
	PurchasesPackage,
} from "react-native-purchases";
import { describe, expect, it } from "vitest";
import { creditPacksFrom } from "./credit-packs";

const pkg = (identifier: string, priceString: string) =>
	({
		identifier: `$rc_${identifier}`,
		product: { identifier, priceString },
	}) as unknown as PurchasesPackage;

const offerings = (packages: PurchasesPackage[] | null) =>
	({
		all: packages
			? { credits: { availablePackages: packages, identifier: "credits" } }
			: {},
		current: null,
	}) as unknown as PurchasesOfferings;

describe("credit packs from the credits offering (#968)", () => {
	it("never offers a pack the server doesn't grant (#974 review)", () => {
		expect(
			creditPacksFrom(
				offerings([
					pkg("xolace_credits_600", "$2.49"),
					pkg("xolace_credits_240", "$0.99"),
				])
			).map((p) => p.id)
		).toEqual(["xolace_credits_240"]);
	});

	it("skips a product that doesn't name its credits", () => {
		expect(
			creditPacksFrom(
				offerings([
					pkg("xolace_plus_monthly", "$9.99"),
					pkg("xolace_credits_", "$1.99"),
					pkg("xolace_credits_0", "$1.99"),
					pkg("xolace_credits_240", "$0.99"),
				])
			).map((p) => p.id)
		).toEqual(["xolace_credits_240"]);
	});
});
