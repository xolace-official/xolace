import { describe, expect, it } from "vitest";
import { giftPurchase, toSign } from "../gift-purchase-model";
import {
	PENDING_SIGNATURE_TTL_MS,
	pendingSignaturesFrom,
	resumed,
} from "./pending-signature-model";

const GIFT = "xolace_gift_credits_240";
const old = { credits: 240, id: "g_old", kind: "credits" as const };
const fresh = { credits: 240, id: "g_new", kind: "credits" as const };

describe("a signature kept on the device (#1026)", () => {
	const kept = {
		keptAt: 1000,
		known: ["g_old"],
		productId: GIFT,
		signature: { name: "Kofi", note: "Happy birthday" },
	};

	it("picks the purchase back up as bought, so the gift that arrives is signed", () => {
		const ready = giftPurchase(resumed(kept), {
			gifts: [fresh, old],
			type: "given",
		});
		expect(toSign(ready)).toEqual({
			giftId: "g_new",
			signature: kept.signature,
		});
	});

	it("reads back only whole entries whose check still stands", () => {
		const now = kept.keptAt + PENDING_SIGNATURE_TTL_MS - 1;
		const stored = {
			pending: {
				blank: { ...kept, signature: { name: " " } },
				long: { ...kept, signature: { note: "x".repeat(201) } },
				notGift: { ...kept, productId: "xolace_credits_240" },
				old: { ...kept, keptAt: 0 },
				user_1: kept,
			},
		};
		expect(pendingSignaturesFrom(stored, now)).toEqual({ user_1: kept });
		expect(pendingSignaturesFrom(stored, now + 1)).toEqual({});
		expect(pendingSignaturesFrom(null, now)).toEqual({});
		expect(pendingSignaturesFrom({ pending: "x" }, now)).toEqual({});
	});
});
