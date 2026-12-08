import { useAuth } from "@clerk/expo";
import { api } from "@xolace/backend/api";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useRef } from "react";
import { arrived } from "../gift-purchase-model";
import {
	dropPendingSignature,
	usePendingSignatures,
} from "./pending-signature";
import { canStillSign, type PendingSignature } from "./pending-signature-model";

/**
 * Signs a bought gift recorded after the Give screen closed, or after the
 * app restarted (#1026): while a signature is kept on the device and that
 * screen isn't up to sign it, this watches "Gifts you've given" for the gift
 * and signs it once. Silent either way: the gift is valid unsigned, and the
 * server answers a second signing with "already_signed".
 */
export function GiftSignatureHost() {
	const { userId } = useAuth();
	const kept = usePendingSignatures(({ giving, pending }) =>
		giving || !userId ? undefined : pending[userId]
	);
	const due = kept && canStillSign(kept, Date.now()) ? kept : undefined;
	const given = useQuery(api.gifts.give.given, due ? {} : "skip");
	const sign = useMutation(api.gifts.sign.sign);
	/** The signature being signed: one call for it, whatever re-renders. */
	const signing = useRef<PendingSignature | null>(null);

	useEffect(() => {
		const gift = due && given && arrived(given, due.productId, due.known);
		if (!(userId && due && gift) || signing.current === due) {
			return;
		}
		signing.current = due;
		sign({ giftId: gift.id, ...due.signature }).then(
			() => {
				// Whatever the answer, these words have had their one gift.
				if (usePendingSignatures.getState().pending[userId] === due) {
					dropPendingSignature(userId);
				}
			},
			() => {
				// Kept: the next time this mounts, or the list changes, tries again.
				signing.current = null;
			}
		);
	}, [userId, due, given, sign]);

	return null;
}
