import { describe, expect, it } from "vitest";
import type { PackForSale } from "@/features/purchases/credit-packs";
import { IDLE } from "@/features/purchases/pack-purchase-model";
import { packsView } from "./packs-model";

const PACKS: PackForSale[] = [
	{ credits: 240, id: "xolace_credits_240", minutes: 4, price: "$0.99" },
	{ credits: 1200, id: "xolace_credits_1200", minutes: 20, price: "$3.99" },
];

describe("packsView: credit packs on Plus & credits (#970)", () => {
	it("offers each pack in credits, with what they buy and the store's price", () => {
		expect(packsView(PACKS, IDLE)).toEqual({
			busy: false,
			offers: [
				{
					id: "xolace_credits_240",
					line: "≈ 4 min of talk or 2 of music. Never expire.",
					pending: false,
					price: "$0.99",
					title: "240 credits",
				},
				{
					id: "xolace_credits_1200",
					line: "≈ 20 min of talk or 12 of music. Never expire.",
					pending: false,
					price: "$3.99",
					title: "1,200 credits",
				},
			],
			status: null,
		});
	});

	it("shows no section while nothing is for sale (the offering doesn't exist yet)", () => {
		expect(packsView([], IDLE)).toBeNull();
	});

	it("marks the pack whose store sheet is up, and nothing else can be bought", () => {
		const view = packsView(PACKS, {
			packId: "xolace_credits_1200",
			step: "buying",
		});
		expect(view?.busy).toBe(true);
		expect(view?.offers.map((o) => o.pending)).toEqual([false, true]);
		expect(view?.offers[1].price).toBe("Buying…");
	});

	it("once bought, says how it's going", () => {
		expect(
			packsView(PACKS, {
				packId: "xolace_credits_1200",
				step: "arrived",
			})
		).toMatchObject({
			busy: false,
			status: {
				line: "1,200 credits added. They never expire.",
				step: "arrived",
			},
		});
		expect(
			packsView([], {
				packId: "xolace_credits_1200",
				step: "on-its-way",
				target: 1200,
			})?.status?.step
		).toBe("on-its-way");
	});

	it("hides the offers only while the bought pack is processing (#976 review)", () => {
		const processing = packsView(PACKS, {
			packId: "xolace_credits_1200",
			step: "processing",
			target: 1200,
		});
		expect(processing?.busy).toBe(true);
		expect(processing?.offers).toEqual([]);
		expect(processing?.status?.step).toBe("processing");
	});

	it("offers the packs again beside the status once it arrived or is on its way (#976 review)", () => {
		for (const purchase of [
			{ packId: "xolace_credits_1200", step: "arrived" as const },
			{
				packId: "xolace_credits_1200",
				step: "on-its-way" as const,
				target: 1200,
			},
		]) {
			const view = packsView(PACKS, purchase);
			expect(view?.busy).toBe(false);
			expect(view?.status?.step).toBe(purchase.step);
			expect(view?.offers.map((o) => [o.id, o.pending, o.price])).toEqual([
				["xolace_credits_240", false, "$0.99"],
				["xolace_credits_1200", false, "$3.99"],
			]);
		}
	});
});
