import type { GiftSignature } from "@xolace/backend/shared";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { zustandJSONStorage } from "@/lib/storage/unified-storage";
import {
	canStillSign,
	type PendingSignature,
	pendingSignaturesFrom,
} from "./pending-signature-model";

interface Stored {
	/** The Give screen is up and signs its own gift. Not stored. */
	giving: boolean;
	/** Per signed-in user: the gift they bought that is still to be signed. */
	pending: Record<string, PendingSignature>;
}

/**
 * The name and note of a gift bought and not yet signed (#1026), kept on the
 * device from the store's "bought" until the gift is signed. The Give screen
 * picks the wait back up from it, and `GiftSignatureHost` signs the gift when
 * that screen has closed or the app restarted before the gift was recorded.
 * It lapses with the server's check of the words
 * (`PENDING_SIGNATURE_TTL_MS`).
 */
export const usePendingSignatures = create<Stored>()(
	persist((): Stored => ({ giving: false, pending: {} }), {
		merge: (stored, current) => ({
			...current,
			pending: pendingSignaturesFrom(stored, Date.now()),
		}),
		name: "xolace-pending-gift-signature",
		partialize: ({ pending }) => ({ pending }),
		storage: createJSONStorage(() => zustandJSONStorage),
		version: 1,
	})
);

/** Keeps the words for the gift `userId` just bought; one gift waits at a time. */
export function keepPendingSignature(
	userId: string,
	bought: {
		productId: string;
		known: readonly string[];
		signature: GiftSignature;
	}
) {
	usePendingSignatures.setState(({ pending }) => ({
		pending: { ...pending, [userId]: { ...bought, keptAt: Date.now() } },
	}));
}

/** The user's gift still to be signed, while its words can still sign. */
export function pendingSignatureOf(
	userId: string | null | undefined
): PendingSignature | undefined {
	const kept = userId
		? usePendingSignatures.getState().pending[userId]
		: undefined;
	return kept && canStillSign(kept, Date.now()) ? kept : undefined;
}

/** The gift was signed, or signing it was given up. */
export function dropPendingSignature(userId: string) {
	usePendingSignatures.setState(({ pending }) => {
		const { [userId]: _done, ...rest } = pending;
		return { pending: rest };
	});
}

export function setGiving(giving: boolean) {
	usePendingSignatures.setState({ giving });
}

/** Tests only. */
export function resetPendingSignaturesForTest() {
	usePendingSignatures.setState({ giving: false, pending: {} });
}
