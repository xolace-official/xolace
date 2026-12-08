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
	it("shows a free user Plus first, then the packs, smallest first", () => {
		const sheet = moreTalkTime({ packs: PACKS, plus: "free", purchase: IDLE });
		expect(sheet.offers.map((o) => [o.kind, o.id])).toEqual([
			["plus", "plus"],
			["pack", "xolace_credits_240"],
			["pack", "xolace_credits_1200"],
		]);
	});

	it("shows a Plus user the packs only", () => {
		const sheet = moreTalkTime({ packs: PACKS, plus: "plus", purchase: IDLE });
		expect(sheet.offers.map((o) => o.kind)).toEqual(["pack", "pack"]);
	});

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

	it("names the minutes that arrived", () => {
		const sheet = moreTalkTime({
			packs: PACKS,
			plus: "free",
			purchase: { packId: "xolace_credits_1200", step: "arrived" },
		});
		expect(sheet.status).toEqual({
			line: "20 talk minutes added. They never expire.",
			step: "arrived",
		});
		expect(sheet.offers).toEqual([]);
		expect(sheet.busy).toBe(false);
	});

	it("on a slow grant says the minutes are on their way", () => {
		const sheet = moreTalkTime({
			packs: PACKS,
			plus: "free",
			purchase: {
				packId: "xolace_credits_240",
				step: "on-its-way",
				target: 300,
			},
		});
		expect(sheet.status).toMatchObject({ step: "on-its-way" });
		expect(sheet.offers).toEqual([]);
	});
});

describe("opened from a piece short of credits (#1002)", () => {
	it("speaks of credits, not talk time: Plus first, then the packs by their credits", () => {
		const sheet = moreTalkTime({
			for: "piece",
			packs: PACKS,
			plus: "free",
			purchase: IDLE,
		});
		expect(sheet.title).toBe("More credits");
		expect(sheet.offers.map((o) => [o.kind, o.id, o.title])).toEqual([
			["plus", "plus", "Xolace+"],
			["pack", "xolace_credits_240", "240 credits"],
			["pack", "xolace_credits_1200", "1,200 credits"],
		]);
	});

	it("tells a Plus user when theirs refill", () => {
		const sheet = moreTalkTime({
			for: "piece",
			packs: [],
			plus: "plus",
			purchase: IDLE,
		});
		expect(sheet.sub).toBe("This month's credits refill on the 1st.");
		expect(sheet.offers).toEqual([]);
	});

	it("names the credits that arrived", () => {
		const sheet = moreTalkTime({
			for: "piece",
			packs: PACKS,
			plus: "free",
			purchase: { packId: "xolace_credits_1200", step: "arrived" },
		});
		expect(sheet.status).toEqual({
			line: "1,200 credits added. They never expire.",
			step: "arrived",
		});
	});

	it("says credits are being added, and on their way when slow", () => {
		const processing = moreTalkTime({
			for: "piece",
			packs: PACKS,
			plus: "free",
			purchase: {
				packId: "xolace_credits_240",
				step: "processing",
				target: 300,
			},
		});
		expect(processing.status?.step).toBe("processing");
		const slow = moreTalkTime({
			for: "piece",
			packs: PACKS,
			plus: "free",
			purchase: {
				packId: "xolace_credits_240",
				step: "on-its-way",
				target: 300,
			},
		});
		expect(slow.status?.step).toBe("on-its-way");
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
