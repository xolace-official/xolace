import { describe, expect, it } from "vitest";
import {
	claimDelay,
	IDLE,
	isBusy,
	isWaiting,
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

describe("claiming a bought pack until it arrives (#974 review)", () => {
	const schedule = () => {
		const delays: number[] = [];
		for (let made = 0; claimDelay(made) !== null; made++) {
			delays.push(claimDelay(made) ?? 0);
		}
		return delays;
	};

	it("claims at once, then retries a few times further apart, then leaves it to the webhook", () => {
		const delays = schedule();
		expect(delays[0]).toBe(0);
		for (const [i, delay] of delays.slice(1).entries()) {
			expect(delay).toBeGreaterThan(delays[i] ?? 0);
		}
		expect(claimDelay(delays.length)).toBeNull();
	});

	it("stays inside the server's claim burst of 5", () => {
		expect(schedule().length).toBeLessThanOrEqual(5);
	});

	it("waits for the credits while processing or on its way, not before or after", () => {
		const buying = run({ packId: PACK, type: "buy" });
		const processing = packPurchase(buying, { target: 540, type: "bought" });
		const onItsWay = packPurchase(processing, { type: "timeout" });
		expect(isWaiting(IDLE)).toBe(false);
		expect(isWaiting(buying)).toBe(false);
		expect(isWaiting(processing)).toBe(true);
		expect(isWaiting(onItsWay)).toBe(true);
		expect(
			isWaiting(packPurchase(onItsWay, { total: 540, type: "granted" }))
		).toBe(false);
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

	it("counts from what was granted when nothing is outstanding", () => {
		expect(targetFor(300, 240, undefined)).toBe(540);
		// Granted already past the old target: the grant is what counts.
		expect(targetFor(600, 240, 540)).toBe(840);
	});

	it("forgets an outstanding target once its credits are granted", () => {
		const pending = { keptAt: NOW, target: 1500 };
		expect(outstandingAfter(pending, 300, NOW)).toBe(1500);
		expect(outstandingAfter(pending, 1500, NOW)).toBeUndefined();
		expect(outstandingAfter(pending, 2000, NOW)).toBeUndefined();
		expect(outstandingAfter(undefined, 300, NOW)).toBeUndefined();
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
	it("reads back each user's target, and nothing that isn't one", () => {
		const kept = { keptAt: NOW - 5000, target: 1500 };
		expect(pendingTargetsFrom({ targets: { user_a: kept } }, NOW)).toEqual({
			user_a: kept,
		});
		expect(
			pendingTargetsFrom(
				{
					targets: {
						a: { keptAt: NOW, target: -1 },
						b: { keptAt: NOW, target: "1500" },
						c: { keptAt: Number.NaN, target: 1500 },
						d: { target: 1500 },
						e: "1500",
						f: 1500.5,
						g: null,
					},
				},
				NOW
			)
		).toEqual({});
		for (const junk of [null, undefined, 3, "x", {}, { targets: [] }]) {
			expect(pendingTargetsFrom(junk, NOW)).toEqual({});
		}
	});

	it("starts the wait now for a target stored before targets expired", () => {
		expect(pendingTargetsFrom({ targets: { user_a: 1500 } }, NOW)).toEqual({
			user_a: { keptAt: NOW, target: 1500 },
		});
	});
});
