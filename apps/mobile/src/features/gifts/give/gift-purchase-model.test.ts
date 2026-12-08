import { describe, expect, it } from "vitest";
import {
	type GiftPurchase,
	giftPurchase,
	IDLE,
	isBusy,
	isWaiting,
	toSign,
} from "./gift-purchase-model";

const GIFT = "xolace_gift_credits_240";
const old = { credits: 240, id: "g_old", kind: "credits" as const };
const fresh = { credits: 240, id: "g_new", kind: "credits" as const };
const bigger = { credits: 1200, id: "g_big", kind: "credits" as const };

const run = (
	state: GiftPurchase,
	...events: Parameters<typeof giftPurchase>[1][]
) => events.reduce(giftPurchase, state);

describe("buying a gift", () => {
	it("waits after the store says bought, then shows the gift that wasn't there before", () => {
		const recording = run(
			IDLE,
			{ known: ["g_old"], productId: GIFT, type: "buy" },
			{ type: "bought" }
		);
		expect(recording).toEqual({
			known: ["g_old"],
			productId: GIFT,
			step: "recording",
		});
		expect(isBusy(recording)).toBe(true);
		expect(isWaiting(recording)).toBe(true);

		// The list without it changes nothing; with it, that gift is ready.
		expect(run(recording, { gifts: [old], type: "given" })).toBe(recording);
		expect(run(recording, { gifts: [fresh, old], type: "given" })).toEqual({
			giftId: "g_new",
			step: "ready",
		});
	});

	it("only takes a new gift of the size that was bought", () => {
		const recording = run(
			IDLE,
			{ known: [], productId: GIFT, type: "buy" },
			{ type: "bought" }
		);
		expect(run(recording, { gifts: [bigger], type: "given" }).step).toBe(
			"recording"
		);
	});

	it("shows a gift that landed while the store's sheet was still up", () => {
		const buying = run(IDLE, { known: [], productId: GIFT, type: "buy" });
		// Seen while buying: not ours yet, since the store hasn't said bought.
		expect(run(buying, { gifts: [fresh], type: "given" })).toBe(buying);
		// The hook hands the list over again once the step moves on.
		expect(
			run(buying, { type: "bought" }, { gifts: [fresh], type: "given" })
		).toEqual({ giftId: "g_new", step: "ready" });
	});

	it("reads as on its way past the timeout, and still shows the gift when it lands", () => {
		const late = run(
			IDLE,
			{ known: [], productId: GIFT, type: "buy" },
			{ type: "bought" },
			{ type: "timeout" }
		);
		expect(late.step).toBe("on-its-way");
		// Still unrecorded: a second purchase would take this one's gift.
		expect(isBusy(late)).toBe(true);
		expect(
			run(late, {
				known: [],
				productId: GIFT,
				signature: { note: "For Kwame" },
				type: "buy",
			})
		).toBe(late);
		expect(isWaiting(late)).toBe(true);
		expect(run(late, { gifts: [fresh], type: "given" })).toEqual({
			giftId: "g_new",
			step: "ready",
		});
	});

	it("a pending payment is on its way at once: no second buy, and its gift still arrives", () => {
		const buying = run(IDLE, { known: [], productId: GIFT, type: "buy" });
		const pending = run(buying, { type: "pending" });
		expect(pending).toEqual({ known: [], productId: GIFT, step: "on-its-way" });
		expect(isBusy(pending)).toBe(true);
		expect(run(pending, { gifts: [fresh], type: "given" })).toEqual({
			giftId: "g_new",
			step: "ready",
		});
	});

	it("goes back to idle on a cancel or a failure", () => {
		const buying = run(IDLE, { known: [], productId: GIFT, type: "buy" });
		expect(run(buying, { type: "cancelled" })).toEqual(IDLE);
		expect(run(buying, { type: "failed" })).toEqual(IDLE);
	});

	it("starts no second purchase while one is under way, but another once one is ready", () => {
		const buying = run(IDLE, { known: [], productId: GIFT, type: "buy" });
		expect(
			run(buying, {
				known: [],
				productId: "xolace_gift_credits_1200",
				type: "buy",
			})
		).toBe(buying);
		const ready: GiftPurchase = { giftId: "g_new", step: "ready" };
		expect(
			run(ready, { known: ["g_new"], productId: GIFT, type: "buy" }).step
		).toBe("buying");
	});

	it("ignores a product that isn't a gift", () => {
		expect(
			run(IDLE, { known: [], productId: "xolace_credits_240", type: "buy" })
		).toBe(IDLE);
	});
});

describe("signing the gift bought (#1026)", () => {
	const signature = { name: "Kofi", note: "Happy birthday" };

	it("carries the name and note checked before buying to the gift that arrives", () => {
		const ready = run(
			IDLE,
			{ known: ["g_old"], productId: GIFT, signature, type: "buy" },
			{ type: "bought" },
			{ type: "timeout" },
			{ gifts: [fresh, old], type: "given" }
		);
		expect(ready).toEqual({ giftId: "g_new", signature, step: "ready" });
		expect(toSign(ready)).toEqual({ giftId: "g_new", signature });

		// Signed once: nothing is left to sign, and the gift stays shown.
		const signed = run(ready, { type: "signed" });
		expect(signed).toEqual({ giftId: "g_new", step: "ready" });
		expect(toSign(signed)).toBeNull();
	});

	it("has nothing to sign for a gift bought unsigned", () => {
		const ready = run(
			IDLE,
			{ known: [], productId: GIFT, type: "buy" },
			{ type: "bought" },
			{ gifts: [fresh], type: "given" }
		);
		expect(ready).toEqual({ giftId: "g_new", step: "ready" });
		expect(toSign(ready)).toBeNull();
		expect(toSign(IDLE)).toBeNull();
	});
});
