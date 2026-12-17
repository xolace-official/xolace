import { type GiftSignature, giftProductOf } from "@xolace/backend/shared";

/**
 * Buying a gift (#1024). The store says bought; the gift is recorded when
 * RevenueCat's webhook or the app's post-purchase action gets there, so the
 * screen waits for a gift of the bought size that wasn't in "Gifts you've
 * given" when the purchase started (`known`), then shows its code. Waiting
 * too long reads "on its way", never an error; a cancel is silent.
 *
 * A name and note checked before buying (#1026) ride along to the gift
 * that arrives, to be signed once, then dropped. Once bought they are kept
 * on the device too (`sign/pending-signature-model.ts`), so a gift recorded after the
 * screen closed or the app restarted is still signed.
 */

/** A gift as "Gifts you've given" lists it, for telling a new one apart. */
export interface ListedGift {
	credits?: number;
	id: string;
	kind: "credits" | "plus_month";
}

/** A name and note that passed the check, to sign the gift with. */
type Signature = GiftSignature;

/** A purchase under way: the size bought, the gifts given before it, and its signature. */
interface Bought {
	known: readonly string[];
	productId: string;
	signature?: Signature;
}

export type GiftPurchase =
	| { step: "idle" }
	| ({ step: "buying" } & Bought)
	/** Bought: waiting for its gift to be recorded. */
	| ({ step: "recording" } & Bought)
	/** `signature`: still to be signed with. */
	| { step: "ready"; giftId: string; signature?: Signature }
	/** Still waiting past the timeout: it can still arrive. */
	| ({ step: "on-its-way" } & Bought);

export type GiftPurchaseEvent =
	/** `known`: the gifts already given when this purchase started. */
	| {
			type: "buy";
			productId: string;
			known: readonly string[];
			signature?: Signature;
	  }
	| { type: "bought" }
	/** The store hasn't charged yet (Ask to Buy, a pending payment): it can still arrive. */
	| { type: "pending" }
	| { type: "cancelled" }
	| { type: "failed" }
	/** The caller's gifts given, as the list query has them now. */
	| { type: "given"; gifts: readonly ListedGift[] }
	| { type: "timeout" }
	/** The gift was signed (or signing was given up): nothing left to sign. */
	| { type: "signed" };

export const IDLE: GiftPurchase = { step: "idle" };

/**
 * True while a purchase is under way, or bought and not yet recorded: no
 * second one starts. A gift is told apart only by its size and that it is
 * new, so a second purchase started while the first is still on its way
 * would take the first's gift (and sign it with the second's note).
 */
export const isBusy = (state: GiftPurchase) =>
	state.step === "buying" ||
	state.step === "recording" ||
	state.step === "on-its-way";

/** True while a bought gift hasn't been recorded yet. */
export const isWaiting = (
	state: GiftPurchase
): state is Extract<GiftPurchase, { step: "recording" | "on-its-way" }> =>
	state.step === "recording" || state.step === "on-its-way";

/** The first gift in `gifts` that is new since the purchase began and of the bought product. */
export function arrived<G extends ListedGift>(
	gifts: readonly G[],
	productId: string,
	known: readonly string[]
): G | undefined {
	const product = giftProductOf(productId);
	if (!product) {
		return undefined;
	}
	return gifts.find(
		(g) =>
			!known.includes(g.id) &&
			g.kind === product.kind &&
			(product.kind !== "credits" || g.credits === product.credits)
	);
}

export function giftPurchase(
	state: GiftPurchase,
	event: GiftPurchaseEvent
): GiftPurchase {
	switch (event.type) {
		case "buy":
			return isBusy(state) || !giftProductOf(event.productId)
				? state
				: {
						known: event.known,
						productId: event.productId,
						step: "buying",
						...(event.signature && { signature: event.signature }),
					};
		case "bought":
			return state.step === "buying" ? { ...state, step: "recording" } : state;
		case "pending":
			return state.step === "buying" ? { ...state, step: "on-its-way" } : state;
		case "cancelled":
		case "failed":
			return state.step === "buying" ? IDLE : state;
		case "given": {
			if (!isWaiting(state)) {
				return state;
			}
			const gift = arrived(event.gifts, state.productId, state.known);
			if (!gift) {
				return state;
			}
			return {
				giftId: gift.id,
				step: "ready",
				...(state.signature && { signature: state.signature }),
			};
		}
		case "signed": {
			if (state.step !== "ready") {
				return state;
			}
			return { giftId: state.giftId, step: "ready" };
		}
		case "timeout":
			return state.step === "recording"
				? { ...state, step: "on-its-way" }
				: state;
		default:
			return state;
	}
}

/** The gift just recorded and the name and note to sign it with, once; null otherwise. */
export function toSign(
	state: GiftPurchase
): { giftId: string; signature: Signature } | null {
	return state.step === "ready" && state.signature
		? { giftId: state.giftId, signature: state.signature }
		: null;
}
