import { PACK_SALE_COPY } from "./pack-sale-copy";

/**
 * Buying a credit pack (#968), from the "More talk time" sheet or "Plus &
 * credits" (#970). The store says bought; the credits land when
 * RevenueCat's webhook or the app's claim grants them, so the seller waits
 * for the credits the caller's packs have ever brought
 * (`credits.packs.bought`) to reach what they were plus this pack: never
 * the balance, which a settling talk or a refill also moves. Waiting too
 * long reads "on its way", never an error; a cancel is silent.
 */

/** How long to show "processing" before "on its way". */
export const PROCESSING_TIMEOUT_MS = 20_000;

/**
 * When to claim a bought pack, counted from the last claim: at once, then
 * again while it hasn't arrived. Four claims stay inside the server's burst
 * of 5 (`creditPackClaim`); past them RevenueCat's webhook still grants it.
 */
const CLAIM_SCHEDULE_MS = [0, 3000, 10_000, 30_000] as const;

/** Milliseconds before the next claim once `made` have been made; null when done. */
export const claimDelay = (made: number): number | null =>
	CLAIM_SCHEDULE_MS[made] ?? null;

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
	/** The store hasn't charged yet (Ask to Buy, a pending payment): it can still arrive. */
	| { type: "pending"; target: number }
	| { type: "cancelled" }
	| { type: "failed" }
	/** Pack credits granted to the caller, ever. */
	| { type: "granted"; total: number }
	| { type: "timeout" };

export const IDLE: PackPurchase = { step: "idle" };

/** True while a purchase is under way: no second one starts. */
export const isBusy = (state: PackPurchase) =>
	state.step === "buying" || state.step === "processing";

/** True while the store's sheet is up for this pack. */
export const isBuying = (state: PackPurchase, packId: string) =>
	state.step === "buying" && state.packId === packId;

/** True while a bought pack's credits haven't arrived yet. */
export const isWaiting = (
	state: PackPurchase
): state is Extract<PackPurchase, { target: number }> =>
	state.step === "processing" || state.step === "on-its-way";

/** True once the pack credits granted, ever, reach a waiting purchase's target. */
export const hasArrived = (state: PackPurchase, granted: number): boolean =>
	isWaiting(state) && granted >= state.target;

/**
 * What the caller's pack credits granted, ever, must reach for a new pack
 * to have arrived. `outstanding` is the target of a pack bought earlier
 * whose credits haven't landed; it outlives the sheet, so that pack's
 * landing never reads as the new one's, even after a close and reopen.
 */
export const targetFor = (
	granted: number,
	credits: number,
	outstanding: number | undefined
): number => Math.max(granted, outstanding ?? 0) + credits;

/**
 * How long a bought pack's target is kept while its credits haven't landed.
 * A grant comes within minutes (the claims, then RevenueCat's webhook and
 * its retries); a pack still not granted after a day (refunded first, say)
 * never will be, and its target would sit above what can ever be granted,
 * so every later pack would read "on its way" for good.
 */
export const PENDING_TARGET_TTL_MS = 24 * 60 * 60 * 1000;

/** A bought pack's target and when (epoch ms) it was kept. */
export interface PendingTarget {
	keptAt: number;
	target: number;
}

/**
 * An outstanding target, or none once its credits have been granted or it
 * has waited `PENDING_TARGET_TTL_MS`.
 */
export const outstandingAfter = (
	pending: PendingTarget | undefined,
	granted: number,
	now: number
): number | undefined =>
	pending !== undefined &&
	granted < pending.target &&
	now - pending.keptAt < PENDING_TARGET_TTL_MS
		? pending.target
		: undefined;

/** Each signed-in user's pending pack target, as kept on the device. */
export type PendingTargets = Readonly<Record<string, PendingTarget>>;

const isCount = (value: unknown): value is number =>
	typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

/** One stored entry; a bare count is the shape from before targets expired. */
function pendingTargetFrom(entry: unknown, now: number): PendingTarget | null {
	if (isCount(entry)) {
		return { keptAt: now, target: entry };
	}
	if (
		typeof entry === "object" &&
		entry !== null &&
		"target" in entry &&
		"keptAt" in entry &&
		isCount(entry.target) &&
		isCount(entry.keptAt)
	) {
		return { keptAt: entry.keptAt, target: entry.target };
	}
	return null;
}

/**
 * Pending targets read back from storage: only whole, non-negative counts.
 * One stored without a time starts its wait at `now`.
 */
export function pendingTargetsFrom(
	stored: unknown,
	now: number
): PendingTargets {
	const targets =
		typeof stored === "object" && stored !== null && "targets" in stored
			? stored.targets
			: null;
	if (
		typeof targets !== "object" ||
		targets === null ||
		Array.isArray(targets)
	) {
		return {};
	}
	const kept: Record<string, PendingTarget> = {};
	for (const [userId, entry] of Object.entries(targets)) {
		const pending = pendingTargetFrom(entry, now);
		if (pending) {
			kept[userId] = pending;
		}
	}
	return kept;
}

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
		case "pending":
			return state.step === "buying"
				? { packId: state.packId, step: "on-its-way", target: event.target }
				: state;
		case "cancelled":
		case "failed":
			return state.step === "buying" ? IDLE : state;
		case "granted":
			return hasArrived(state, event.total) && isWaiting(state)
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

/** How a bought pack is going, as one line; null before the store said bought. */
export interface PackStatus {
	line: string;
	step: "processing" | "arrived" | "on-its-way";
}

/**
 * The line for a bought pack: processing, arrived (with what it added, when
 * the pack is still for sale), or on its way. Never an error. In talk minutes,
 * or in credits where the pack was bought for a piece (#1002).
 */
export function packStatus(
	purchase: PackPurchase,
	packs: readonly { id: string; minutes: number; credits: number }[],
	unit: "minutes" | "credits" = "minutes"
): PackStatus | null {
	const lines =
		unit === "credits" ? PACK_SALE_COPY.credits : PACK_SALE_COPY.status;
	switch (purchase.step) {
		case "processing":
			return { line: lines.processing, step: purchase.step };
		case "arrived": {
			const pack = packs.find((p) => p.id === purchase.packId);
			return {
				line: pack ? lines.arrived(pack[unit]) : lines.onItsWay,
				step: purchase.step,
			};
		}
		case "on-its-way":
			return { line: lines.onItsWay, step: purchase.step };
		default:
			return null;
	}
}
