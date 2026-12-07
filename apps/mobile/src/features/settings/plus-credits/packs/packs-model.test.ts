import { describe, expect, it } from "vitest";
import type { PackForSale } from "@/features/purchases/credit-packs";
import { IDLE } from "@/features/purchases/pack-purchase-model";
import { packsView } from "./packs-model";

const PACKS: PackForSale[] = [
	{ credits: 240, id: "xolace_credits_240", minutes: 4, price: "$0.99" },
	{ credits: 1200, id: "xolace_credits_1200", minutes: 20, price: "$3.99" },
];

describe("packsView: credit packs on Plus & credits (#970)", () => {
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
