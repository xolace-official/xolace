import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { zustandJSONStorage } from "@/lib/storage/unified-storage";
import type { DeviceContact } from "./plain-item-model";

/**
 * The phone contacts picked for kits' reach out slots, on this phone only: the
 * server keeps just "filled on a device" (#1235), so a third party's identifier
 * never leaves it. Keyed by `deviceFillKey(installId, itemKey)`.
 */
interface ReachOutMemory {
	contacts: Record<string, DeviceContact>;
}

const isContact = (value: unknown): value is DeviceContact =>
	typeof value === "object" &&
	value !== null &&
	typeof (value as DeviceContact).contactId === "string" &&
	typeof (value as DeviceContact).name === "string" &&
	typeof (value as DeviceContact).number === "string";

function validContacts(stored: unknown): ReachOutMemory["contacts"] {
	const contacts =
		typeof stored === "object" && stored !== null
			? (stored as { contacts?: unknown }).contacts
			: undefined;
	if (typeof contacts !== "object" || contacts === null) {
		return {};
	}
	return Object.fromEntries(
		Object.entries(contacts).filter(([, value]) => isContact(value))
	);
}

export const useReachOutMemory = create<ReachOutMemory>()(
	persist((): ReachOutMemory => ({ contacts: {} }), {
		merge: (stored, current) => ({
			...current,
			contacts: validContacts(stored),
		}),
		name: "xolace-kit-reach-out-contacts",
		storage: createJSONStorage(() => zustandJSONStorage),
		version: 1,
	})
);

/** Keep a picked contact for one slot, or forget it (null) when the slot takes a person. */
export function keepContact(key: string, contact: DeviceContact | null) {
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
