import { describe, expect, it } from "vitest";
import {
	MAKE_OFFER,
	YOUR_INSTALLED,
	YOUR_MADE,
} from "../dev/fixtures-your-kits";
import { deviceFillKey } from "../items/device-fills";
import {
	contactsToSweep,
	type InstalledRow,
	knownNotices,
	madeStateLabel,
	remixNotices,
	reviewNotices,
	yourKitsState,
} from "./your-kits-model";

describe("Your kits", () => {
	it("is loading until the read answers, closed while kits are off", () => {
		expect(yourKitsState(undefined)).toEqual({ phase: "loading" });
		expect(yourKitsState(null)).toEqual({ phase: "closed" });
	});

	it("lists what the server sends, their own kits apart from the ones they added", () => {
		const [first, second] = YOUR_INSTALLED as [InstalledRow, InstalledRow];
		const installed = [{ ...first, madeByYou: true as const }, second];
		expect(
			yourKitsState({ complete: true, installed }, YOUR_MADE, MAKE_OFFER)
		).toEqual({
			installed: [second],
			made: YOUR_MADE,
			offer: MAKE_OFFER,
			phase: "ready",
		});
	});
});

describe("notes on kits others remixed", () => {
	it("is one line a kit, and skips a kind this build doesn't know", () => {
		const note = (kitName: string, kind = "remixed") => ({ kind, kitName });
		expect(
			remixNotices([note("A"), note("B"), note("A"), note("C", "featured")])
		).toEqual([
			{ kitName: "A", times: 2 },
			{ kitName: "B", times: 1 },
		]);
	});
});

describe("what the team decided on their kits", () => {
	it("is each kit's latest, with why, beside the remixes", () => {
		const news = (id: string, kitId: string, kind: string, note?: string) => ({
			id,
			kind,
			kitId,
			kitName: `Kit ${kitId}`,
			note,
		});
		const notices = [
			news("n4", "a", "approved"),
			news("n3", "b", "rejected", "It names your sister"),
			news("n2", "a", "changes_asked", "Which tea?"),
			news("n1", "a", "remixed"),
		];
		expect(reviewNotices(notices)).toEqual([
			{ id: "n4", kind: "approved", kitId: "a", kitName: "Kit a" },
			{
				id: "n3",
				kind: "rejected",
				kitId: "b",
				kitName: "Kit b",
				note: "It names your sister",
			},
		]);
		expect(remixNotices(notices)).toEqual([{ kitName: "Kit a", times: 1 }]);
		// All of them are seen, the older one the latest stands for too.
		expect(knownNotices([...notices, news("n0", "a", "featured")])).toEqual(
			notices
		);
	});

	it("shows on the kit's row", () => {
		expect(madeStateLabel("in_review")).toBe("In review");
		expect(madeStateLabel("changes_asked")).toBe("Changes asked for");
		expect(madeStateLabel("rejected")).toBe("Not on the shelf");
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
