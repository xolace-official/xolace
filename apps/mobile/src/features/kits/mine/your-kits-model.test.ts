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
	madeLine,
	numbersNotices,
	opensKit,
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

describe("the numbers of a kit they made (#1254)", () => {
	it("come after where it stands, once there are any", () => {
		expect(madeLine({ state: "listed" })).toBe("On the shelf");
		expect(madeLine({ numbers: {}, state: "listed" })).toBe("On the shelf");
		expect(
			madeLine({ numbers: { addedBand: 50, helpedTenths: 7 }, state: "listed" })
		).toBe(
			"On the shelf · 50+ people added it · About 7 in 10 say it helped · as of Monday"
		);
		expect(madeLine({ numbers: { addedBand: 60 }, state: "new_state" })).toBe(
			"About 60 people added it · as of Monday"
		);
	});

	it("say so once in a note of their own, and hide no decision", () => {
		const news = (id: string, kind: string) => ({
			id,
			kind,
			kitId: "a",
			kitName: "Exam night",
		});
		const notices = [news("n2", "first_numbers"), news("n1", "approved")];
		expect(knownNotices(notices)).toEqual(notices);
		expect(numbersNotices(notices)).toEqual([
			{ id: "n2", kitId: "a", kitName: "Exam night" },
		]);
		expect(reviewNotices(notices).map(({ id }) => id)).toEqual(["n1"]);
	});
});

describe("what the team decided on their kits", () => {
	it("keeps a pause and a kit they reported apart from where their kit stands", () => {
		const news = (id: string, kitId: string, kind: string) => ({
			id,
			kind,
			kitId,
			kitName: "Exam night",
		});
		const shown = reviewNotices([
			news("n5", "a", "relisted"),
			news("n4", "a", "submissions_paused"),
			news("n3", "a", "delisted_by_report"),
			news("n2", "b", "report_looked_at"),
			news("n1", "b", "report_looked_at"),
		]);
		expect(shown.map(({ kind }) => kind)).toEqual([
			"relisted",
			"submissions_paused",
			"report_looked_at",
			"report_looked_at",
		]);
		// Never what came of it: a tap would show whether it's gone.
		expect(shown.filter(opensKit).map(({ kitId }) => kitId)).toEqual([
			"a",
			"a",
		]);
	});

	it("tells of a kit they had that's gone, or an item of it, and opens only what's left (#1248)", () => {
		const news = (id: string, kitId: string, kind: string, item?: string) => ({
			id,
			item,
			kind,
			kitId,
			kitName: "Exam night",
		});
		const shown = reviewNotices([
			news("n4", "a", "copy_taken_down"),
			news("n3", "a", "copy_item_taken_down"),
			news("n2", "b", "copy_item_taken_down"),
			news("n1", "c", "item_taken_down", "Skip dinner"),
			news("n0", "d", "taken_down"),
		]);
		expect(shown.map((notice) => [notice.kind, opensKit(notice)])).toEqual([
			["copy_taken_down", false],
			["copy_item_taken_down", true],
			["item_taken_down", true],
			["taken_down", true],
		]);
	});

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
			news("n0", "c", "update_rejected"),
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
			{ id: "n0", kind: "update_rejected", kitId: "c", kitName: "Kit c" },
		]);
		expect(remixNotices(notices)).toEqual([{ kitName: "Kit a", times: 1 }]);
		// All of them are seen, the older one the latest stands for too.
		expect(knownNotices([...notices, news("n5", "a", "featured")])).toEqual(
			notices
		);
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
