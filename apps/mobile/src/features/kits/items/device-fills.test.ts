import { describe, expect, it } from "vitest";
import {
	INSTALLED,
	INSTALLED_FILLED,
	INSTALLED_PERSON,
	THIS_PHONE,
} from "../dev/fixtures";
import { deviceFillKey, installFills, staleFills } from "./device-fills";

describe("dropping contacts that are no longer this phone's fill", () => {
	const kofi = {
		contactId: "c1",
		name: "Kofi (test)",
		number: "+233200000000",
	};
	const slot = deviceFillKey(INSTALLED.installId, "i4");
	const elsewhere = deviceFillKey("install_other", "i4");
	const kept = { [elsewhere]: kofi, [slot]: kofi };

	it("keeps the contact while the server says this phone filled the slot", () => {
		expect(staleFills(INSTALLED_FILLED, kept, THIS_PHONE)).toEqual([]);
	});

	it("drops it once another phone refilled the slot, or with no key of its own", () => {
		expect(
			staleFills(INSTALLED_FILLED, kept, "9d2e4a10-77b5-4c3e-8f0a-61c2d9b3e5a4")
		).toEqual([slot]);
		expect(staleFills(INSTALLED_FILLED, kept, null)).toEqual([slot]);
	});

	it("drops it once a person or no one fills the slot, and leaves other kits alone", () => {
		expect(staleFills(INSTALLED_PERSON, kept, THIS_PHONE)).toEqual([slot]);
		expect(staleFills(INSTALLED, kept, THIS_PHONE)).toEqual([slot]);
	});
});

describe("dropping a removed kit's contacts", () => {
	it("takes every contact this phone keeps for that install, and no other", () => {
		const mine = deviceFillKey("install_1", "i4");
		const other = deviceFillKey("install_2", "i4");
		const contact = { contactId: "c", name: "Ama (test)", number: "+1" };
		expect(
			installFills("install_1", { [mine]: contact, [other]: contact })
		).toEqual([mine]);
		expect(installFills("install_1", { [other]: contact })).toEqual([]);
	});
});
