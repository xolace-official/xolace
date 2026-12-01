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
	it("reads each pack's credits from the shared catalogue, smallest first", () => {
		const packs = creditPacksFrom(
			offerings([
				pkg("xolace_credits_3600", "$12.99"),
				pkg("xolace_credits_240", "$0.99"),
				pkg("xolace_credits_1200", "$4.49"),
			])
		);
		expect(
			packs.map(({ id, credits, minutes, price }) => ({
				credits,
				id,
				minutes,
				price,
			}))
		).toEqual([
			{ credits: 240, id: "xolace_credits_240", minutes: 4, price: "$0.99" },
			{ credits: 1200, id: "xolace_credits_1200", minutes: 20, price: "$4.49" },
			{
				credits: 3600,
				id: "xolace_credits_3600",
				minutes: 60,
				price: "$12.99",
			},
		]);
		expect(packs[0]?.pkg.product.identifier).toBe("xolace_credits_240");
	});

	it("shows nothing until the credits offering exists", () => {
		expect(creditPacksFrom(null)).toEqual([]);
		expect(creditPacksFrom(offerings(null))).toEqual([]);
		expect(creditPacksFrom(offerings([]))).toEqual([]);
	});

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
