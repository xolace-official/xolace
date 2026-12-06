import { GIFT_PRODUCTS } from "@xolace/backend/shared";

/**
 * Buying a gift (#1024). The store says bought; the gift is recorded when
 * RevenueCat's webhook or the app's post-purchase action gets there, so the
 * screen waits for a gift of the bought size that wasn't in "Gifts you've
 * given" when the purchase started (`known`), then shows its code. Waiting
 * too long reads "on its way", never an error; a cancel is silent.
 */

/** A gift as "Gifts you've given" lists it, for telling a new one apart. */
export type ListedGift = {
	id: string;
	kind: "credits" | "plus_month";
	credits?: number;
};

export type GiftPurchase =
	| { step: "idle" }
	| { step: "buying"; productId: string; known: readonly string[] }
	/** Bought: waiting for its gift to be recorded. */
	| { step: "recording"; productId: string; known: readonly string[] }
	| { step: "ready"; giftId: string }
	/** Still waiting past the timeout: it can still arrive. */
	| { step: "on-its-way"; productId: string; known: readonly string[] };

export type GiftPurchaseEvent =
	/** `known`: the gifts already given when this purchase started. */
	| { type: "buy"; productId: string; known: readonly string[] }
	| { type: "bought" }
	| { type: "cancelled" }
	| { type: "failed" }
	/** The caller's gifts given, as the list query has them now. */
	| { type: "given"; gifts: readonly ListedGift[] }
	| { type: "timeout" };

export const IDLE: GiftPurchase = { step: "idle" };

/** True while a purchase is under way: no second one starts. */
export const isBusy = (state: GiftPurchase) =>
	state.step === "buying" || state.step === "recording";

/** True while a bought gift hasn't been recorded yet. */
export const isWaiting = (
	state: GiftPurchase
): state is Extract<GiftPurchase, { step: "recording" | "on-its-way" }> =>
	state.step === "recording" || state.step === "on-its-way";

const isGift = (productId: string) => Object.hasOwn(GIFT_PRODUCTS, productId);

/** The first gift in `gifts` that is new since the purchase began and of the bought product. */
function arrived(
	gifts: readonly ListedGift[],
	productId: string,
	known: readonly string[]
): ListedGift | undefined {
	const product = GIFT_PRODUCTS[productId];
	return gifts.find(
		(g) =>
			!known.includes(g.id) &&
			g.kind === product?.kind &&
			(product.kind !== "credits" || g.credits === product.credits)
	);
}

export function giftPurchase(
	state: GiftPurchase,
	event: GiftPurchaseEvent
): GiftPurchase {
	switch (event.type) {
		case "buy":
			return isBusy(state) || !isGift(event.productId)
				? state
				: { known: event.known, productId: event.productId, step: "buying" };
		case "bought":
			return state.step === "buying" ? { ...state, step: "recording" } : state;
		case "cancelled":
		case "failed":
			return state.step === "buying" ? IDLE : state;
		case "given": {
			if (!isWaiting(state)) {
				return state;
			}
			const gift = arrived(event.gifts, state.productId, state.known);
			return gift ? { giftId: gift.id, step: "ready" } : state;
		}
		case "timeout":
			return state.step === "recording"
				? { ...state, step: "on-its-way" }
				: state;
		default:
			return state;
	}
}
