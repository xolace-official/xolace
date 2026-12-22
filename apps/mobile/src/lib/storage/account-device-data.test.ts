import Storage from "expo-sqlite/kv-store";
import { describe, expect, it, vi } from "vitest";
import {
	clearAccountDeviceData,
	REACH_OUT_CONTACTS_STORE,
	resetWithAccount,
} from "./account-device-data";
import { zustandJSONStorage } from "./unified-storage";

const KEPT = JSON.stringify({ state: { contacts: { "i:k": {} } }, version: 1 });
const saved = () => zustandJSONStorage.getItem(REACH_OUT_CONTACTS_STORE);

describe("clearing what an account kept on the phone", () => {
	it("removes the picked contacts from the device, even when their store never loaded", async () => {
		await zustandJSONStorage.setItem(REACH_OUT_CONTACTS_STORE, KEPT);
		await clearAccountDeviceData();
		expect(await saved()).toBeNull();
	});

	it("resets a loaded store in memory first, so it can't write them back", async () => {
		await zustandJSONStorage.setItem(REACH_OUT_CONTACTS_STORE, KEPT);
		const seen: unknown[] = [];
		resetWithAccount(() => {
			seen.push(zustandJSONStorage.getItem(REACH_OUT_CONTACTS_STORE));
		});
		await clearAccountDeviceData();
		// Tests share modules (`isolate: false`), so a loaded store may reset
		// first and write its empty copy: what counts is that the saved copy is
		// still there while resets run, and gone after.
		const during = await Promise.all(seen);
		expect(during).toHaveLength(1);
		expect(during[0]).toEqual(expect.any(String));
		expect(await saved()).toBeNull();
	});

	it("leaves nothing of a contact still being saved, though async writes can land out of order", async () => {
		vi.useFakeTimers();
		const { removeItem, setItem } = Storage;
		// expo-sqlite's async writes run side by side: worst case, each lands before the one asked for ahead of it.
		let takes = 100;
		const landLater = (write: () => Promise<void>) => {
			takes -= 10;
			return new Promise<void>((resolve) => {
				setTimeout(() => resolve(write()), takes);
			});
		};
		const setting = vi
			.spyOn(Storage, "setItem")
			.mockImplementation((name, value) =>
				landLater(() => setItem.call(Storage, name, value))
			);
		const removing = vi
			.spyOn(Storage, "removeItem")
			.mockImplementation((name) =>
				landLater(() => removeItem.call(Storage, name))
			);
		try {
			const kept = zustandJSONStorage.setItem(REACH_OUT_CONTACTS_STORE, KEPT);
			const cleared = clearAccountDeviceData();
			const readAtOnce = saved();
			await vi.runAllTimersAsync();
			await Promise.all([kept, cleared]);
			expect(saved()).toBeNull();
			expect(readAtOnce).toBeNull();
		} finally {
			setting.mockRestore();
			removing.mockRestore();
			vi.useRealTimers();
		}
	});
});
