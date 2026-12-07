import { describe, expect, it } from "vitest";
import type { PackForSale } from "@/features/purchases/credit-packs";
import { IDLE } from "@/features/purchases/pack-purchase-model";
import { moreTalkTime } from "./more-talk-time-model";

const PACKS: PackForSale[] = [
	{ credits: 240, id: "xolace_credits_240", minutes: 4, price: "$0.99" },
	{ credits: 1200, id: "xolace_credits_1200", minutes: 20, price: "$4.49" },
];

describe("the More talk time sheet (#967)", () => {
	it("offers a free user Plus, with its monthly talk minutes", () => {
		const sheet = moreTalkTime({ packs: [], plus: "free", purchase: IDLE });
		expect(sheet.offers.map((o) => o.id)).toEqual(["plus"]);
	});

	it("never offers Plus to a Plus user out of credits", () => {
		const sheet = moreTalkTime({ packs: [], plus: "plus", purchase: IDLE });
		expect(sheet.offers).toEqual([]);
	});

	it("offers nothing while Plus is still loading, packs included", () => {
		const sheet = moreTalkTime({
			packs: PACKS,
			plus: "loading",
			purchase: IDLE,
		});
		expect(sheet.offers).toEqual([]);
	});
});

describe("credit packs on the sheet (#968)", () => {
	it("while the store sheet is up, marks the pack being bought and holds every offer", () => {
		const sheet = moreTalkTime({
			packs: PACKS,
			plus: "free",
			purchase: { packId: "xolace_credits_1200", step: "buying" },
		});
		expect(sheet.busy).toBe(true);
		expect(sheet.offers.map((o) => o.pending)).toEqual([false, false, true]);
		expect(sheet.status).toBeNull();
	});

	it("once bought, says it's processing, never an error, and offers nothing more", () => {
		const sheet = moreTalkTime({
			packs: PACKS,
			plus: "plus",
			purchase: {
				packId: "xolace_credits_240",
				step: "processing",
				target: 300,
			},
		});
		expect(sheet.offers).toEqual([]);
		expect(sheet.busy).toBe(true);
		expect(sheet.status).toMatchObject({ step: "processing" });
	});
});

describe("buying a pack for someone else (#1028)", () => {
	it("links to giving a gift whenever packs are for sale, for free and Plus users alike", () => {
		for (const plus of ["free", "plus"] as const) {
			const sheet = moreTalkTime({ packs: PACKS, plus, purchase: IDLE });
			expect(sheet.giftLink).not.toBeNull();
		}
	});

	it("has no link with no packs for sale, while Plus loads, or once a pack is bought", () => {
		expect(
			moreTalkTime({ packs: [], plus: "free", purchase: IDLE }).giftLink
		).toBeNull();
		expect(
			moreTalkTime({ packs: PACKS, plus: "loading", purchase: IDLE }).giftLink
		).toBeNull();
		expect(
			moreTalkTime({
				packs: PACKS,
				plus: "plus",
				purchase: {
					packId: "xolace_credits_240",
					step: "processing",
					target: 300,
				},
			}).giftLink
		).toBeNull();
	});
});
