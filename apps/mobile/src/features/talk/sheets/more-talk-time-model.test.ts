import { describe, expect, it } from "vitest";
import type { PackForSale } from "@/features/purchases/credit-packs";
import { IDLE } from "@/features/purchases/pack-purchase-model";
import { moreTalkTime } from "./more-talk-time-model";

const PACKS: PackForSale[] = [
	{ credits: 240, id: "xolace_credits_240", minutes: 4, price: "$0.99" },
	{ credits: 1200, id: "xolace_credits_1200", minutes: 20, price: "$4.49" },
];

const PLUS_OFFER = {
	cta: "See Xolace+",
	id: "plus",
	kind: "plus",
	line: "30 talk minutes every month, plus everything else",
	pending: false,
	title: "Xolace+",
};

describe("the More talk time sheet (#967)", () => {
	it("offers a free user Plus, with its monthly talk minutes", () => {
		expect(moreTalkTime({ packs: [], plus: "free", purchase: IDLE })).toEqual({
			busy: false,
			done: "Not now",
			giftLink: null,
			offers: [PLUS_OFFER],
			status: null,
			sub: "You're out of talk time for now. Your free minutes refill on the 1st.",
			title: "More talk time",
		});
	});

	it("never offers Plus to a Plus user out of credits", () => {
		const sheet = moreTalkTime({ packs: [], plus: "plus", purchase: IDLE });
		expect(sheet.offers).toEqual([]);
		expect(sheet.sub).toBe(
			"You've used this month's 30 talk minutes. They refill on the 1st."
		);
		expect(sheet.done).toBe("OK");
	});

	it("offers nothing while Plus is still loading, packs included", () => {
		const sheet = moreTalkTime({
			packs: PACKS,
			plus: "loading",
			purchase: IDLE,
		});
		expect(sheet.offers).toEqual([]);
		expect(sheet.sub).toBe(
			"You're out of talk time for now. It refills on the 1st."
		);
	});
});

describe("credit packs on the sheet (#968)", () => {
	it("shows a free user Plus first, then the packs, smallest first", () => {
		const sheet = moreTalkTime({ packs: PACKS, plus: "free", purchase: IDLE });
		expect(sheet.offers).toEqual([
			PLUS_OFFER,
			{
				cta: "$0.99",
				id: "xolace_credits_240",
				kind: "pack",
				line: "240 credits. Never expire.",
				pending: false,
				title: "4 talk minutes",
			},
			{
				cta: "$4.49",
				id: "xolace_credits_1200",
				kind: "pack",
				line: "1,200 credits. Never expire.",
				pending: false,
				title: "20 talk minutes",
			},
		]);
		expect(sheet.sub).toBe(
			"You're out of talk time for now. Your free minutes refill on the 1st, and minutes you buy never expire."
		);
		expect(sheet.done).toBe("Not now");
	});

	it("shows a Plus user the packs only", () => {
		const sheet = moreTalkTime({ packs: PACKS, plus: "plus", purchase: IDLE });
		expect(sheet.offers.map((o) => o.kind)).toEqual(["pack", "pack"]);
		expect(sheet.sub).toBe(
			"You've used this month's 30 talk minutes. They refill on the 1st, and minutes you buy never expire."
		);
		expect(sheet.done).toBe("Not now");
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
		expect(sheet.status).toEqual({
			line: "Adding your talk minutes…",
			step: "processing",
		});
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
		expect(sheet.done).toBe("Done");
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
		expect(sheet.status).toEqual({
			line: "Your talk minutes are on their way. They can take a few minutes to show up.",
			step: "on-its-way",
		});
		expect(sheet.offers).toEqual([]);
		expect(sheet.done).toBe("OK");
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
		expect(sheet.sub).toBe(
			"Your free credits refill on the 1st, and credits you buy never expire."
		);
		expect(sheet.offers).toEqual([
			{
				cta: "See Xolace+",
				id: "plus",
				kind: "plus",
				line: "More credits every month, plus everything else",
				pending: false,
				title: "Xolace+",
			},
			{
				cta: "$0.99",
				id: "xolace_credits_240",
				kind: "pack",
				line: "Never expire.",
				pending: false,
				title: "240 credits",
			},
			{
				cta: "$4.49",
				id: "xolace_credits_1200",
				kind: "pack",
				line: "Never expire.",
				pending: false,
				title: "1,200 credits",
			},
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
		expect(processing.status?.line).toBe("Adding your credits…");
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
		expect(slow.status?.line).toBe(
			"Your credits are on their way. They can take a few minutes to show up."
		);
	});
});

describe("buying a pack for someone else (#1028)", () => {
	it("links to giving a gift whenever packs are for sale, for free and Plus users alike", () => {
		for (const plus of ["free", "plus"] as const) {
			const sheet = moreTalkTime({ packs: PACKS, plus, purchase: IDLE });
			expect(sheet.giftLink).toBe("Buy for someone else");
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
