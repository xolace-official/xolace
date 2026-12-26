import { zustandJSONStorage } from "./unified-storage";

/**
 * What an account keeps on this phone that holds someone else's details, so
 * it goes when the account leaves the phone: every sign-out (`clearingWidget`),
 * a session Clerk ends on its own, a wipe and account deletion. Each store is
 * named here, so it is cleared from the device even in a session where its
 * module never loaded; a loaded one also resets what it holds in memory.
 *
 * Chat v1's encrypted copy of the chats isn't here: it also goes when someone else signs in
 * with no sign-out between (`features/chat/cache/chat-cache.ts`).
 */

/** Kits' reach out slots: the phone contacts picked for them (#1235). */
export const REACH_OUT_CONTACTS_STORE = "xolace-kit-reach-out-contacts";

const STORES = [REACH_OUT_CONTACTS_STORE] as const;

const resets = new Set<() => void>();
let clears = 0;

/**
 * How many times the account's device data has been cleared. A write that
 * waits on the server reads it first and drops itself if it changed, so a
 * reply landing after sign-out can't put someone's details back.
 */
export const accountClears = () => clears;

/** A loaded store's in-memory reset, run before its saved copy is removed. */
export function resetWithAccount(reset: () => void) {
	resets.add(reset);
}

/** Clears every store above, in memory and on the device. */
export async function clearAccountDeviceData(): Promise<void> {
	clears += 1;
	for (const reset of resets) {
		reset();
	}
	await Promise.all(STORES.map((name) => zustandJSONStorage.removeItem(name)));
}
