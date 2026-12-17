import {
	type GiftSignature,
	giftProductOf,
	giftSignatureOf,
	isSigned,
} from "@xolace/backend/shared";
import type { GiftPurchase } from "../gift-purchase-model";

/**
 * A bought gift still to be signed, as the device keeps it: enough to tell
 * the gift apart when it is recorded, and the words that passed the check.
 */
export interface PendingSignature {
	keptAt: number;
	known: readonly string[];
	productId: string;
	signature: GiftSignature;
}

/** As long as the server vouches for checked words (`SIGNATURE_CHECK_TTL_MS`). */
export const PENDING_SIGNATURE_TTL_MS = 24 * 60 * 60 * 1000;

/** False once the check behind it has lapsed: its words can no longer sign. */
export const canStillSign = (pending: PendingSignature, now: number) =>
	now - pending.keptAt < PENDING_SIGNATURE_TTL_MS;

/** The purchase a kept signature picks up from: bought, its gift awaited. */
export const resumed = ({
	known,
	productId,
	signature,
}: PendingSignature): GiftPurchase => ({
	known,
	productId,
	signature,
	step: "recording",
});

function pendingSignatureFrom(
	entry: unknown,
	now: number
): PendingSignature | null {
	if (typeof entry !== "object" || entry === null) {
		return null;
	}
	const { keptAt, known, productId, signature } = entry as Record<
		string,
		unknown
	>;
	if (
		!(
			typeof keptAt === "number" &&
			typeof productId === "string" &&
			giftProductOf(productId) &&
			Array.isArray(known) &&
			known.every((id) => typeof id === "string") &&
			typeof signature === "object" &&
			signature !== null
		)
	) {
		return null;
	}
	const { name, note } = signature as Record<string, unknown>;
	const words = giftSignatureOf({
		...(typeof name === "string" && { name }),
		...(typeof note === "string" && { note }),
	});
	const pending = words &&
		isSigned(words) && { keptAt, known, productId, signature: words };
	return pending && canStillSign(pending, now) ? pending : null;
}

/** Pending signatures read back from storage, per user: whole and unexpired only. */
export function pendingSignaturesFrom(
	stored: unknown,
	now: number
): Record<string, PendingSignature> {
	const pending =
		typeof stored === "object" && stored !== null && "pending" in stored
			? stored.pending
			: null;
	if (typeof pending !== "object" || pending === null) {
		return {};
	}
	const kept: Record<string, PendingSignature> = {};
	for (const [userId, entry] of Object.entries(pending)) {
		const whole = pendingSignatureFrom(entry, now);
		if (whole) {
			kept[userId] = whole;
		}
	}
	return kept;
}
