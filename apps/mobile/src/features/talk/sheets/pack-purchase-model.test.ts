import { describe, expect, it } from "vitest";
import {
	CLAIM_SCHEDULE_MS,
	claimDelay,
	IDLE,
	isBusy,
	isWaiting,
	type PackPurchase,
	packPurchase,
	targetFor,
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

describe("claiming a bought pack until it arrives (#974 review)", () => {
	it("claims at once, then retries a few times further apart, then leaves it to the webhook", () => {
		expect(claimDelay(0)).toBe(0);
		const delays = CLAIM_SCHEDULE_MS.map((_, made) => claimDelay(made));
		expect(delays).toEqual([...CLAIM_SCHEDULE_MS]);
		for (const [i, delay] of CLAIM_SCHEDULE_MS.slice(1).entries()) {
			expect(delay).toBeGreaterThan(CLAIM_SCHEDULE_MS[i] ?? 0);
		}
		expect(claimDelay(CLAIM_SCHEDULE_MS.length)).toBeNull();
	});

	it("stays inside the server's claim burst of 5", () => {
		expect(CLAIM_SCHEDULE_MS.length).toBeLessThanOrEqual(5);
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

describe("a second pack bought while the first is on its way (#974 review)", () => {
	it("waits for both packs' credits, so the first landing doesn't read as the second", () => {
		const onItsWay = run(
			{ packId: PACK, type: "buy" },
			{ target: 540, type: "bought" },
			{ type: "timeout" }
		);
		// 300 granted so far; the first pack's 240 hasn't landed.
		const target = targetFor(onItsWay, 300, 240);
		expect(target).toBe(780);
		const second = run(
			{ packId: PACK, type: "buy" },
			{ target, type: "bought" }
		);
		expect(packPurchase(second, { total: 540, type: "granted" })).toBe(second);
		expect(packPurchase(second, { total: 780, type: "granted" }).step).toBe(
			"arrived"
		);
	});

	it("counts from what was granted when nothing is outstanding", () => {
		expect(targetFor(IDLE, 300, 240)).toBe(540);
		const arrived = run(
			{ packId: PACK, type: "buy" },
			{ target: 540, type: "bought" },
			{ total: 540, type: "granted" }
		);
		expect(targetFor(arrived, 540, 1200)).toBe(1740);
		// Granted already past the old target: the grant is what counts.
		const onItsWay = run(
			{ packId: PACK, type: "buy" },
			{ target: 540, type: "bought" },
			{ type: "timeout" }
		);
		expect(targetFor(onItsWay, 600, 240)).toBe(840);
	});
});
