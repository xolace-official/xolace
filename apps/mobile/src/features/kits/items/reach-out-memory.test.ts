import { describe, expect, it, vi } from "vitest";
import { clearAccountDeviceData } from "@/lib/storage/account-device-data";
import { zustandJSONStorage } from "@/lib/storage/unified-storage";
import {
	deviceKeyNow,
	forgetContacts,
	keepContact,
	useReachOutMemory,
} from "./reach-out-memory";

vi.mock("expo-crypto", () => ({
	randomUUID: () => "0b6f1c6e-3c2d-4f7a-9a51-2f4b8d1e7c90",
}));

const KOFI = { contactId: "c1", name: "Kofi (test)", number: "+233200000000" };
const saved = () => zustandJSONStorage.getItem("xolace-kit-reach-out-contacts");

describe("the contacts this phone keeps for reach out slots", () => {
	it("makes one random device key per install and keeps it", () => {
		const key = deviceKeyNow();
		expect(key).toBe("0b6f1c6e-3c2d-4f7a-9a51-2f4b8d1e7c90");
		expect(deviceKeyNow()).toBe(key);
	});

	it("keeps and forgets a slot's contact", () => {
		keepContact("install_1:i4", KOFI);
		keepContact("install_1:i5", KOFI);
		forgetContacts(["install_1:i4"]);
		expect(useReachOutMemory.getState().contacts).toEqual({
			"install_1:i5": KOFI,
		});
	});

	it("goes, contacts and device key, in memory and on the device, when the account leaves", async () => {
		deviceKeyNow();
		keepContact("install_1:i4", KOFI);
		expect(JSON.stringify(await saved())).toContain("Kofi (test)");

		await clearAccountDeviceData();

		expect(useReachOutMemory.getState()).toMatchObject({
			contacts: {},
			deviceKey: null,
		});
		expect(await saved()).toBeNull();
	});
});
