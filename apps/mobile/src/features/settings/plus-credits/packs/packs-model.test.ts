import { describe, expect, it } from "vitest";
import type { PackForSale } from "@/features/purchases/credit-packs";
import { IDLE } from "@/features/purchases/pack-purchase-model";
import { packsView } from "./packs-model";

const PACKS: PackForSale[] = [
	{ credits: 240, id: "xolace_credits_240", minutes: 4, price: "$0.99" },
	{ credits: 1200, id: "xolace_credits_1200", minutes: 20, price: "$3.99" },
];

describe("packsView: credit packs on Plus & credits (#970)", () => {
	it("offers each pack with its minutes, credits and the store's price", () => {
		expect(packsView(PACKS, IDLE)).toEqual({
			busy: false,
			offers: [
				{
					id: "xolace_credits_240",
					line: "240 credits. Never expire.",
					pending: false,
					price: "$0.99",
					title: "4 talk minutes",
				},
				{
					id: "xolace_credits_1200",
					line: "1,200 credits. Never expire.",
					pending: false,
					price: "$3.99",
					title: "20 talk minutes",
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

	it("once bought, says how it's going in place of the offers", () => {
		expect(
			packsView(PACKS, {
				packId: "xolace_credits_1200",
				step: "arrived",
			})
		).toEqual({
			busy: false,
			offers: [],
			status: {
				line: "20 talk minutes added. They never expire.",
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
});
