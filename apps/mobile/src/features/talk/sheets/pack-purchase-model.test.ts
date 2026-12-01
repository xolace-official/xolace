import { describe, expect, it } from "vitest";
import {
	IDLE,
	isBusy,
	type PackPurchase,
	packPurchase,
} from "./pack-purchase-model";

const PACK = "xolace_credits_240";

const run = (...events: Parameters<typeof packPurchase>[1][]): PackPurchase =>
	events.reduce(packPurchase, IDLE);

describe("buying a credit pack (#968)", () => {
	it("waits for the pack's credits to be granted after the store says bought, then shows it arrived", () => {
		const buying = run({ packId: PACK, type: "buy" });
		expect(buying).toEqual({ packId: PACK, step: "buying" });
		const processing = packPurchase(buying, { target: 540, type: "bought" });
		expect(processing).toEqual({
			packId: PACK,
			step: "processing",
			target: 540,
		});
		// The pack credits granted so far haven't reached this pack yet.
		expect(packPurchase(processing, { total: 360, type: "granted" })).toBe(
			processing
		);
		expect(packPurchase(processing, { total: 540, type: "granted" })).toEqual({
			packId: PACK,
			step: "arrived",
		});
	});

	it("says it's on its way when the balance hasn't risen in time, never an error", () => {
		expect(
			run(
				{ packId: PACK, type: "buy" },
				{ target: 540, type: "bought" },
				{ type: "timeout" }
			)
		).toEqual({ packId: PACK, step: "on-its-way", target: 540 });
	});

	it("a grant that lands after the timeout still shows it arrived", () => {
		expect(
			run(
				{ packId: PACK, type: "buy" },
				{ target: 540, type: "bought" },
				{ type: "timeout" },
				{ total: 540, type: "granted" }
			)
		).toEqual({ packId: PACK, step: "arrived" });
	});

	it("a cancelled or failed purchase goes back to the packs", () => {
		expect(run({ packId: PACK, type: "buy" }, { type: "cancelled" })).toBe(
			IDLE
		);
		expect(run({ packId: PACK, type: "buy" }, { type: "failed" })).toBe(IDLE);
	});

	it("is busy while buying or processing, and ignores a second buy then", () => {
		const buying = run({ packId: PACK, type: "buy" });
		expect(isBusy(buying)).toBe(true);
		expect(packPurchase(buying, { packId: "other", type: "buy" })).toBe(buying);
		const processing = packPurchase(buying, { target: 540, type: "bought" });
		expect(isBusy(processing)).toBe(true);
		expect(packPurchase(processing, { packId: "other", type: "buy" })).toBe(
			processing
		);
		expect(isBusy(IDLE)).toBe(false);
		expect(isBusy(packPurchase(processing, { type: "timeout" }))).toBe(false);
	});

	it("ignores a timeout or grant that isn't waited for", () => {
		expect(packPurchase(IDLE, { type: "timeout" })).toBe(IDLE);
		expect(packPurchase(IDLE, { total: 9999, type: "granted" })).toBe(IDLE);
	});
});
