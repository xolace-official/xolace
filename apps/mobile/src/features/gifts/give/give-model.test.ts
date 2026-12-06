import type { Id } from "@xolace/backend/dataModel";
import type {
	PurchasesOfferings,
	PurchasesPackage,
} from "react-native-purchases";
import { describe, expect, it } from "vitest";
import type { GiftPurchase } from "./gift-purchase-model";
import {
	type GivenGift,
	giftOffersFrom,
	givenView,
	offersView,
	readyView,
	statusLine,
} from "./give-model";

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
		expect(
			offers.map(({ id, credits, price }) => ({ credits, id, price }))
		).toEqual([
			{ credits: 240, id: "xolace_gift_credits_240", price: "$2.99" },
			{ credits: 3600, id: "xolace_gift_credits_3600", price: "$24.99" },
		]);
	});

	it("offers nothing until the gifts offering exists", () => {
		expect(giftOffersFrom(null)).toEqual([]);
		expect(
			giftOffersFrom(
				offerings([pkg("xolace_gift_credits_240", "$2.99")], "credits")
			)
		).toEqual([]);
	});

	it("names each size with what it buys, and marks the one being bought", () => {
		const offers = [
			{ credits: 240, id: "xolace_gift_credits_240", price: "$2.99" },
			{ credits: 1200, id: "xolace_gift_credits_1200", price: "$9.99" },
		];
		const buying: GiftPurchase = {
			known: [],
			productId: "xolace_gift_credits_1200",
			step: "buying",
		};
		expect(offersView(offers, buying)).toEqual({
			busy: true,
			offers: [
				{
					id: "xolace_gift_credits_240",
					line: "≈ 4 min of talk or 2 of music",
					price: "$2.99",
					title: "240 credits",
				},
				{
					id: "xolace_gift_credits_1200",
					line: "≈ 20 min of talk or 12 of music",
					price: "Buying…",
					title: "1,200 credits",
				},
			],
		});
		expect(offersView([], { step: "idle" })).toBeNull();
	});
});

describe("how buying a gift is going", () => {
	it("says so while it's being made or on its way, and nothing otherwise", () => {
		const waiting = { known: [], productId: "xolace_gift_credits_240" };
		expect(statusLine({ ...waiting, step: "recording" })).toBe(
			"Making your gift…"
		);
		expect(statusLine({ ...waiting, step: "on-its-way" })).toMatch(
			/on its way/
		);
		expect(statusLine({ ...waiting, step: "buying" })).toBeNull();
		expect(statusLine({ giftId: "g1", step: "ready" })).toBeNull();
	});

	it("shows the ready gift's code, link and what it gives", () => {
		const ready: GiftPurchase = { giftId: "g2", step: "ready" };
		const given = [
			gift(),
			gift({
				code: "AB2C-3DEF",
				credits: 1200,
				id: "g2",
				link: "https://www.xolaceinc.com/gift/AB2C-3DEF",
			}),
		];
		expect(readyView(ready, given)).toEqual({
			code: "AB2C-3DEF",
			id: "g2",
			line: "Send them the link, or read them the code. It never expires.",
			link: "https://www.xolaceinc.com/gift/AB2C-3DEF",
			title: "1,200 credits, ready to give",
		});
		expect(readyView({ step: "idle" }, given)).toBeNull();
		expect(readyView(ready, undefined)).toBeNull();
	});
});

describe("Gifts you've given", () => {
	it("shows each gift's size, date, code and whether it was claimed", () => {
		const rows = givenView([gift({ claimed: true, id: "g2" }), gift()], day);
		expect(rows).toEqual([
			expect.objectContaining({
				id: "g2",
				line: "2026-12-06 · K7QX-29PM",
				status: "Claimed",
				title: "240 credits",
			}),
			expect.objectContaining({ id: "g1", status: "Not claimed yet" }),
		]);
		expect(rows[1]?.spoken).toBe(
			"240 credits, bought 2026-12-06. Code K 7 Q X - 2 9 P M. Not claimed yet. Share its link."
		);
	});
});
