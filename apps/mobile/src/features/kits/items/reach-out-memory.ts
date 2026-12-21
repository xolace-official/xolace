import { randomUUID } from "expo-crypto";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import {
	accountClears,
	REACH_OUT_CONTACTS_STORE,
	resetWithAccount,
} from "@/lib/storage/account-device-data";
import { zustandJSONStorage } from "@/lib/storage/unified-storage";
import type { DeviceContact } from "./device-fills";

/**
 * The phone contacts picked for kits' reach out slots, on this phone only: the
 * server keeps just "filled on a device" and `deviceKey` (#1235), so a third
 * party's details never leave it. Keyed by `deviceFillKey(installId, itemKey)`.
 *
 * `deviceKey` is a random key this install of the app makes on its first pick:
 * it tells this phone a fill is still its own (`fillsFor`), and names nothing
 * about the person, the contact or the phone. All of it goes when the account
 * leaves the phone: sign-out, a wipe, account deletion (`account-device-data.ts`).
 */
interface ReachOutMemory {
	contacts: Record<string, DeviceContact>;
	deviceKey: string | null;
}

const NOTHING: ReachOutMemory = { contacts: {}, deviceKey: null };

const isContact = (value: unknown): value is DeviceContact =>
	typeof value === "object" &&
	value !== null &&
	typeof (value as DeviceContact).contactId === "string" &&
	typeof (value as DeviceContact).name === "string" &&
	typeof (value as DeviceContact).number === "string";

function validMemory(stored: unknown): ReachOutMemory {
	if (typeof stored !== "object" || stored === null) {
		return NOTHING;
	}
	const { contacts, deviceKey } = stored as {
		contacts?: unknown;
		deviceKey?: unknown;
	};
	return {
		contacts:
			typeof contacts === "object" && contacts !== null
				? Object.fromEntries(
						Object.entries(contacts).filter(([, value]) => isContact(value))
					)
				: {},
		deviceKey: typeof deviceKey === "string" ? deviceKey : null,
	};
}

export const useReachOutMemory = create<ReachOutMemory>()(
	persist((): ReachOutMemory => NOTHING, {
		merge: (stored, current) => ({ ...current, ...validMemory(stored) }),
		name: REACH_OUT_CONTACTS_STORE,
		storage: createJSONStorage(() => zustandJSONStorage),
		version: 1,
	})
);

/** This install's device key, made now if it has none yet. */
export function deviceKeyNow(): string {
	const kept = useReachOutMemory.getState().deviceKey;
	if (kept) {
		return kept;
	}
	const made = randomUUID();
	useReachOutMemory.setState({ deviceKey: made });
	return made;
}

/**
 * Keep a picked contact for one slot, or forget it (null) when the slot takes
 * a person. `since` is `accountClears()` read before the save it follows: if
 * the account left the phone meanwhile, nothing is kept.
 */
export function keepContact(
	key: string,
	contact: DeviceContact | null,
	since: number
) {
	if (accountClears() !== since) {
		return;
	}
	useReachOutMemory.setState(({ contacts }) => {
		const next = { ...contacts };
		if (contact) {
			next[key] = contact;
		} else {
			delete next[key];
		}
		return { contacts: next };
	});
}

/** Drop the contacts that are no longer this phone's fill (`staleFills`). */
export function forgetContacts(keys: readonly string[]) {
	if (keys.length === 0) {
		return;
	}
	useReachOutMemory.setState(({ contacts }) => {
		const next = { ...contacts };
		for (const key of keys) {
			delete next[key];
		}
		return { contacts: next };
	});
}

/** Every picked contact and the device key gone: the account left this phone. */
function clearReachOutMemory() {
	useReachOutMemory.setState(NOTHING, true);
}

// Loaded, the store empties in memory too when the account leaves the phone.
resetWithAccount(clearReachOutMemory);
