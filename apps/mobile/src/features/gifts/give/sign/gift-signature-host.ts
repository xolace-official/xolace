import { usePendingGiftSignature } from "./use-pending-gift-signature";

/**
 * Signs a bought gift recorded after the Give screen closed, or after the
 * app restarted (#1026): see `usePendingGiftSignature`. Silent either way: the gift is valid unsigned, and the
 * server answers a second signing with "already_signed".
 */
export function GiftSignatureHost() {
	usePendingGiftSignature();
	return null;
}
