import type { Id } from "@xolace/backend/dataModel";
import type {
	PurchasesOfferings,
	PurchasesPackage,
} from "react-native-purchases";
import { describe, expect, it } from "vitest";
import type { GiftPurchase } from "./gift-purchase-model";
import {
	type GivenGift,
	giftCard,
	giftOffersFrom,
	givenView,
	offersView,
	signView,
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

	it("offers a month of Xolace+ after the credit gifts (#1028)", () => {
		const offers = giftOffersFrom(
			offerings([
				pkg("xolace_gift_plus_month", "$7.99"),
				pkg("xolace_gift_credits_240", "$2.99"),
			])
		);
		expect(offers.map(({ pkg: _, ...offer }) => offer)).toEqual([
			{
				credits: 240,
				id: "xolace_gift_credits_240",
				kind: "credits",
				price: "$2.99",
			},
			{ id: "xolace_gift_plus_month", kind: "plus_month", price: "$7.99" },
		]);
		expect(offersView(offers, { step: "idle" })?.offers[1]).toEqual({
			id: "xolace_gift_plus_month",
			line: "Starts when they claim it",
			price: "$7.99",
			title: "A month of Xolace+",
		});
		expect(offersView(offers, { step: "idle" })?.footnote).toBe(
			"Credits arrive as purchased credits, which never expire. A month of Xolace+ starts when they claim it, or once the Xolace+ they have ends. What you hold doesn't change."
		);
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
			{
				credits: 240,
				id: "xolace_gift_credits_240",
				kind: "credits" as const,
				price: "$2.99",
			},
			{
				credits: 1200,
				id: "xolace_gift_credits_1200",
				kind: "credits" as const,
				price: "$9.99",
			},
		];
		const buying: GiftPurchase = {
			known: [],
			productId: "xolace_gift_credits_1200",
			step: "buying",
		};
		expect(offersView(offers, buying)).toEqual({
			busy: true,
			// No month of Xolace+ for sale: the footnote doesn't name one.
			footnote:
				"Credits arrive as purchased credits, which never expire. What you hold doesn't change.",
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

	it("shows the gift just bought, with its code, link and what it gives", () => {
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
		expect(giftCard(ready, null, given, day)).toEqual({
			code: "AB2C-3DEF",
			id: "g2",
			line: "Send them the link, or read them the code. It never expires.",
			link: "https://www.xolaceinc.com/gift/AB2C-3DEF",
			spokenCode: "A B 2 C, 3 D E F",
			title: "1,200 credits, ready to give",
		});
		expect(giftCard({ step: "idle" }, null, given, day)).toBeNull();
		expect(giftCard(ready, null, undefined, day)).toBeNull();
	});

	it("shows a gift given before, picked from the list, until a new one is ready", () => {
		const given = [gift({ claimed: true })];
		expect(giftCard({ step: "idle" }, "g1", given, day)).toMatchObject({
			code: "K7QX-29PM",
			line: "Bought 2026-12-06 · Claimed",
			title: "240 credits",
		});
		const fresh = gift({ id: "g2" });
		expect(
			giftCard({ giftId: "g2", step: "ready" }, "g1", [fresh, ...given], day)
				?.id
		).toBe("g2");
	});

	it("shows the gift just bought as claimed once its recipient claims it", () => {
		const ready: GiftPurchase = { giftId: "g1", step: "ready" };
		expect(giftCard(ready, null, [gift({ claimed: true })], day)).toMatchObject(
			{
				line: "Bought 2026-12-06 · Claimed",
				title: "240 credits",
			}
		);
	});

	it("names a Plus month as a month, never as 0 credits", () => {
		const plus = gift({ credits: undefined, id: "g3", kind: "plus_month" });
		expect(givenView([plus], day)[0]?.title).toBe("A month of Xolace+");
		expect(
			giftCard({ giftId: "g3", step: "ready" }, null, [plus], day)?.title
		).toBe("A month of Xolace+, ready to give");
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
			"240 credits, bought 2026-12-06. Code K 7 Q X, 2 9 P M. Not claimed yet. Shows its code and link."
		);
	});
});

describe("signing a gift before buying it (#1026)", () => {
	const offers = [
		{
			credits: 240,
			id: "xolace_gift_credits_240",
			kind: "credits" as const,
			price: "$2.99",
		},
	];

	it("says the note is being checked on the size tapped, and buys nothing else meanwhile", () => {
		expect(
			offersView(offers, { step: "idle" }, "xolace_gift_credits_240")
		).toMatchObject({
			busy: true,
			offers: [{ price: "Checking…" }],
		});
		expect(offersView(offers, { step: "idle" }, null)).toMatchObject({
			busy: false,
			offers: [{ price: "$2.99" }],
		});
	});

	it("buys nothing while the last gift is still being signed", () => {
		const ready: GiftPurchase = { giftId: "g1", step: "ready" };
		expect(offersView(offers, ready, null, true)).toMatchObject({
			busy: true,
			offers: [{ price: "$2.99" }],
		});
		expect(offersView(offers, ready, null, false)?.busy).toBe(false);
	});

	it("counts the note against its limit once something is typed", () => {
		expect(signView({ name: "", note: "", refusal: null })).toEqual({
			locked: false,
			name: "",
			note: "",
			noteCount: "",
			refusal: null,
		});
		expect(signView({ name: "Kofi", note: "Hi there", refusal: null })).toEqual(
			{
				locked: false,
				name: "Kofi",
				note: "Hi there",
				noteCount: "8/200",
				refusal: null,
			}
		);
	});

	it("holds the fields still while a check, a purchase or a signing is in flight", () => {
		expect(
			signView({ locked: true, name: "Kofi", note: "Hi", refusal: null }).locked
		).toBe(true);
	});

	it("shows why a note was refused until it's edited", () => {
		expect(
			signView({ name: "", note: "Hi", refusal: "Could you take it out?" })
		).toMatchObject({ refusal: "Could you take it out?" });
	});
});
