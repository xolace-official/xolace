import { beforeEach, describe, expect, it } from "vitest";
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

const KOFI = { contactId: "c1", name: "Kofi (test)", number: "+233200000000" };
const saved = () => zustandJSONStorage.getItem("xolace-kit-reach-out-contacts");

const UUID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/;

// Another file on this worker may have left some.
beforeEach(() => {
	useReachOutMemory.setState({ contacts: {}, deviceKey: null });
});

describe("the contacts this phone keeps for reach out slots", () => {
	it("makes one random device key per install and keeps it", () => {
		const key = deviceKeyNow();
		expect(key).toMatch(UUID);
		expect(deviceKeyNow()).toBe(key);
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
