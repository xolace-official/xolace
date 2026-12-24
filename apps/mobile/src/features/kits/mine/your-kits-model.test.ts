import { describe, expect, it } from "vitest";
import { YOUR_INSTALLED } from "../dev/fixtures-your-kits";
import { deviceFillKey } from "../items/device-fills";
import { contactsToSweep } from "./your-kits-model";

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
		expect(
			contactsToSweep({ complete: true, installed: YOUR_INSTALLED }, contacts)
		).toEqual([orphan]);
	});

	it("sweeps nothing while the list loads, with kits off, or unless the server read every install", () => {
		expect(contactsToSweep(undefined, contacts)).toEqual([]);
		expect(contactsToSweep(null, contacts)).toEqual([]);
		// A short list can still be cut short: taken-down kits are skipped.
		expect(
			contactsToSweep({ complete: false, installed: [] }, contacts)
		).toEqual([]);
		// An older backend doesn't say.
		expect(contactsToSweep({ installed: [] } as never, contacts)).toEqual([]);
	});
});
