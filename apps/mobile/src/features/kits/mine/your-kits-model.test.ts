import { describe, expect, it } from "vitest";
import { YOUR_INSTALLED } from "../dev/fixtures";
import { deviceFillKey } from "../items/device-fills";
import { contactsToSweep, yourKitsState } from "./your-kits-model";

describe("Your kits", () => {
	it("is loading until the read answers, closed while kits are off", () => {
		expect(yourKitsState(undefined)).toEqual({ phase: "loading" });
		expect(yourKitsState(null)).toEqual({ phase: "closed" });
	});

	it("lists what the server sends, in its order", () => {
		expect(yourKitsState({ installed: YOUR_INSTALLED })).toEqual({
			installed: YOUR_INSTALLED,
			phase: "ready",
		});
	});
});

describe("contacts for kits no longer in Your kits", () => {
	const contact = {
		contactId: "c1",
		name: "Ama (test)",
		number: "+233200000001",
	};
	const held = YOUR_INSTALLED[0]?.installId ?? "";
	const kept = deviceFillKey(held, "i4");
	const orphan = deviceFillKey("install_gone", "i4");
	const contacts = { [kept]: contact, [orphan]: contact };

	it("sweeps only the contacts of installs the list no longer holds", () => {
		expect(contactsToSweep({ installed: YOUR_INSTALLED }, contacts)).toEqual([
			orphan,
		]);
	});

	it("sweeps nothing while the list loads, with kits off, or on a list that may be cut short", () => {
		expect(contactsToSweep(undefined, contacts)).toEqual([]);
		expect(contactsToSweep(null, contacts)).toEqual([]);
		const full = Array.from({ length: 100 }, (_, i) => ({
			...(YOUR_INSTALLED[0] as NonNullable<(typeof YOUR_INSTALLED)[0]>),
			installId: `install_${i}` as never,
		}));
		expect(contactsToSweep({ installed: full }, contacts)).toEqual([]);
	});
});
