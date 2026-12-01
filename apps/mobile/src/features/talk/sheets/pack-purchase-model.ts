/**
 * Buying a credit pack from the "More talk time" sheet (#968). The store
 * says bought; the credits land when RevenueCat's webhook or the app's
 * claim grants them, so the sheet waits for the credits the caller's packs
 * have ever brought (`credits.packs.bought`) to reach what they were plus
 * this pack: never the balance, which a settling talk or a refill also
 * moves. Waiting too long reads "on its way", never an error; a cancel is
 * silent.
 */

/** How long to show "processing" before "on its way". */
export const PROCESSING_TIMEOUT_MS = 20_000;

export type PackPurchase =
	| { step: "idle" }
	| { step: "buying"; packId: string }
	/** Bought: waiting for pack credits granted, ever, to reach `target`. */
	| { step: "processing"; packId: string; target: number }
	| { step: "arrived"; packId: string }
	/** Still waiting past the timeout: it can still arrive. */
	| { step: "on-its-way"; packId: string; target: number };

export type PackPurchaseEvent =
	| { type: "buy"; packId: string }
	| { type: "bought"; target: number }
	| { type: "cancelled" }
	| { type: "failed" }
	/** Pack credits granted to the caller, ever. */
	| { type: "granted"; total: number }
	| { type: "timeout" };

export const IDLE: PackPurchase = { step: "idle" };

/** True while a purchase is under way: no second one starts. */
export const isBusy = (state: PackPurchase) =>
	state.step === "buying" || state.step === "processing";

/** The next state; anything not expected in a state leaves it as it is. */
export function packPurchase(
	state: PackPurchase,
	event: PackPurchaseEvent
): PackPurchase {
	switch (event.type) {
		case "buy":
			return isBusy(state) ? state : { packId: event.packId, step: "buying" };
		case "bought":
			return state.step === "buying"
				? { packId: state.packId, step: "processing", target: event.target }
				: state;
		case "cancelled":
		case "failed":
			return state.step === "buying" ? IDLE : state;
		case "granted":
			return (state.step === "processing" || state.step === "on-its-way") &&
				event.total >= state.target
				? { packId: state.packId, step: "arrived" }
				: state;
		case "timeout":
			return state.step === "processing"
				? { packId: state.packId, step: "on-its-way", target: state.target }
				: state;
		default:
			return state;
	}
}
