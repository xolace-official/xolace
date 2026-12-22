import { describe, expect, it } from "vitest";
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
});
