import { describe, expect, it } from "vitest";
import {
	claimDelay,
	IDLE,
	isBusy,
	outstandingAfter,
	type PackPurchase,
	PENDING_TARGET_TTL_MS,
	packPurchase,
	pendingTargetsFrom,
	targetFor,
} from "./pack-purchase-model";

const PACK = "xolace_credits_240";
const NOW = 1_800_000_000_000;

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

	it("a pending payment is on its way at once, and arrives when granted", () => {
		const pending = run(
			{ packId: PACK, type: "buy" },
			{ target: 540, type: "pending" }
		);
		expect(pending).toEqual({ packId: PACK, step: "on-its-way", target: 540 });
		expect(packPurchase(pending, { total: 540, type: "granted" })).toEqual({
			packId: PACK,
			step: "arrived",
		});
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
});

describe("claiming a bought pack until it arrives (#974 review)", () => {
	const schedule = () => {
		const delays: number[] = [];
		for (let made = 0; claimDelay(made) !== null; made++) {
			delays.push(claimDelay(made) ?? 0);
		}
		return delays;
	};

	it("stays inside the server's claim burst of 5", () => {
		expect(schedule().length).toBeLessThanOrEqual(5);
	});
});

describe("a pack bought while an earlier one is still on its way (#974 review)", () => {
	it("waits for both packs' credits, even after the sheet was closed and reopened", () => {
		// 300 granted; a 1,200 pack bought: outstanding until 1,500 is granted.
		const first = targetFor(300, 1200, undefined);
		expect(first).toBe(1500);
		// The sheet closes (its state goes) and reopens; a 240 pack is bought.
		const target = targetFor(
			300,
			240,
			outstandingAfter({ keptAt: NOW, target: first }, 300, NOW)
		);
		expect(target).toBe(1740);
		const second = run(
			{ packId: PACK, type: "buy" },
			{ target, type: "bought" }
		);
		// The first pack landing isn't the second arriving.
		expect(packPurchase(second, { total: 1500, type: "granted" })).toBe(second);
		expect(packPurchase(second, { total: 1740, type: "granted" }).step).toBe(
			"arrived"
		);
	});

	it("forgets a target whose credits never landed, so a later pack can arrive", () => {
		// 300 granted; a 1,200 pack bought and refunded before its grant.
		const pending = { keptAt: NOW, target: 1500 };
		const justBefore = NOW + PENDING_TARGET_TTL_MS - 1;
		expect(outstandingAfter(pending, 300, justBefore)).toBe(1500);
		const after = NOW + PENDING_TARGET_TTL_MS;
		expect(outstandingAfter(pending, 300, after)).toBeUndefined();
		// The next 240 pack waits for 540, which its grant reaches.
		const target = targetFor(300, 240, outstandingAfter(pending, 300, after));
		const next = run({ packId: PACK, type: "buy" }, { target, type: "bought" });
		expect(packPurchase(next, { total: 540, type: "granted" }).step).toBe(
			"arrived"
		);
	});
});

describe("pending pack targets kept across an app restart (#974 review)", () => {
	it("starts the wait now for a target stored before targets expired", () => {
		expect(pendingTargetsFrom({ targets: { user_a: 1500 } }, NOW)).toEqual({
			user_a: { keptAt: NOW, target: 1500 },
		});
	});
});
