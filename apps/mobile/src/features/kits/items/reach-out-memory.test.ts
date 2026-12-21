import { describe, expect, it, vi } from "vitest";
import {
	accountClears,
	clearAccountDeviceData,
} from "@/lib/storage/account-device-data";
import { zustandJSONStorage } from "@/lib/storage/unified-storage";
import {
	deviceKeyNow,
	forgetContacts,
	keepContact,
	useReachOutMemory,
} from "./reach-out-memory";

// A fresh key on every call, so keeping one is what the test sees.
const made = vi.hoisted(() => ({ count: 0 }));
vi.mock("expo-crypto", () => ({
	randomUUID: () => {
		made.count += 1;
		return `0b6f1c6e-3c2d-4f7a-9a51-${String(made.count).padStart(12, "0")}`;
	},
}));

const KOFI = { contactId: "c1", name: "Kofi (test)", number: "+233200000000" };
const saved = () => zustandJSONStorage.getItem("xolace-kit-reach-out-contacts");

describe("the contacts this phone keeps for reach out slots", () => {
	it("makes one random device key per install and keeps it", () => {
		const key = deviceKeyNow();
		expect(deviceKeyNow()).toBe(key);
		expect(made.count).toBe(1);
	});

	it("keeps and forgets a slot's contact", () => {
		keepContact("install_1:i4", KOFI, accountClears());
		keepContact("install_1:i5", KOFI, accountClears());
		forgetContacts(["install_1:i4"]);
		expect(useReachOutMemory.getState().contacts).toEqual({
			"install_1:i5": KOFI,
		});
	});

	it("goes, contacts and device key, in memory and on the device, when the account leaves", async () => {
		const key = deviceKeyNow();
		keepContact("install_1:i4", KOFI, accountClears());
		expect(JSON.stringify(await saved())).toContain("Kofi (test)");

		await clearAccountDeviceData();

		const { contacts, deviceKey } = useReachOutMemory.getState();
		expect(contacts).toEqual({});
		expect(deviceKey).toBeNull();
		expect(await saved()).toBeNull();
		expect(deviceKeyNow()).not.toBe(key);
	});

	it("keeps nothing from a save the account left the phone during", async () => {
		const since = accountClears();
		let answer: (ok: boolean) => void = () => undefined;
		const save = new Promise<boolean>((resolve) => {
			answer = resolve;
		});
		const kept = save.then((ok) => {
			if (ok) {
				keepContact("install_1:i4", KOFI, since);
			}
		});

		await clearAccountDeviceData();
		answer(true);
		await kept;

		expect(useReachOutMemory.getState().contacts).toEqual({});
		expect(await saved()).toBeNull();
	});
});
