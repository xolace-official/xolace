import type { Id } from "@xolace/backend/dataModel";
import type {
	PurchasesOfferings,
	PurchasesPackage,
} from "react-native-purchases";
import { describe, expect, it } from "vitest";
import { type GivenGift, giftCard, giftOffersFrom } from "./give-model";

const pkg = (identifier: string, priceString: string) =>
	({ product: { identifier, priceString } }) as unknown as PurchasesPackage;

const offerings = (packages: PurchasesPackage[], id = "gifts") =>
	({
		all: { [id]: { availablePackages: packages } },
	}) as unknown as PurchasesOfferings;

type GiftOver = Omit<Partial<GivenGift>, "id"> & { id?: string };

const gift = ({ id = "g1", ...over }: GiftOver = {}): GivenGift => ({
	claimed: false,
	code: "K7QX-29PM",
	createdAt: Date.UTC(2026, 11, 6, 12),
	credits: 240,
	id: id as Id<"gifts">,
	kind: "credits",
	link: "https://www.xolaceinc.com/gift/K7QX-29PM",
	...over,
});

const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

describe("the gifts for sale", () => {
	it("offers only catalogue gifts from the gifts offering, smallest first", () => {
		const offers = giftOffersFrom(
			offerings([
				pkg("xolace_gift_credits_3600", "$24.99"),
				pkg("xolace_credits_240", "$0.99"),
				pkg("xolace_gift_credits_240", "$2.99"),
				pkg("xolace_gift_unknown", "$1.00"),
			])
		);
		expect(offers.map(({ pkg: _, ...offer }) => offer)).toEqual([
			{
				credits: 240,
				id: "xolace_gift_credits_240",
				kind: "credits",
				price: "$2.99",
			},
			{
				credits: 3600,
				id: "xolace_gift_credits_3600",
				kind: "credits",
				price: "$24.99",
			},
		]);
	});
});

describe("how buying a gift is going", () => {
	it("shows a gift given before, picked from the list, until a new one is ready", () => {
		const given = [gift({ claimed: true })];
		expect(giftCard({ step: "idle" }, "g1", given, day)).toMatchObject({
			code: "K7QX-29PM",
		});
		const fresh = gift({ id: "g2" });
		expect(
			giftCard({ giftId: "g2", step: "ready" }, "g1", [fresh, ...given], day)
				?.id
		).toBe("g2");
	});
});
