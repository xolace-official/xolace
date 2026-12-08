import { describe, expect, it } from "vitest";
import { CONVERSATIONS, DIRECTORY, PEOPLE } from "../dev/fixtures";
import {
	filterChips,
	presentIds,
	rosterCards,
	settleSnapshot,
} from "./roster-model";

describe("filterChips", () => {
	it("hides the row when there's under two to choose from", () => {
		expect(
			filterChips(
				DIRECTORY.slice(1, 2).map((x) => ({ ...x, specialties: ["grief"] })),
				null
			)
		).toEqual([]);
	});

	it("keeps an active filter nobody declares, so there's a way back", () => {
		expect(filterChips(DIRECTORY, "burnout").map((c) => c.slug)).toContain(
			"burnout"
		);
	});
});

describe("rosterCards", () => {
	it("marks the Xolacers already talking with you", () => {
		const cards = rosterCards(DIRECTORY, CONVERSATIONS, null, null);
		expect(cards.find((c) => c.id === PEOPLE.maya)?.talking).toBe(true);
		expect(cards.find((c) => c.id === PEOPLE.kojo)?.talking).toBe(false);
	});

	it("filters by specialty, then lifts the snapshot's present people", () => {
		const cards = rosterCards(
			DIRECTORY,
			[],
			"studies",
			new Set<string>([PEOPLE.esi])
		);
		expect(cards.map((c) => c.name)).toEqual(["Esi", "Maya"]);
	});

	it("leaves the directory's own order alone", () => {
		const before = DIRECTORY.map((x) => x.displayName);
		rosterCards(DIRECTORY, [], null, presentIds(DIRECTORY));
		expect(DIRECTORY.map((x) => x.displayName)).toEqual(before);
	});
});

describe("settleSnapshot", () => {
	it("holds the order while the roster is up, and sorts afresh after a visit to Chats", () => {
		const first = settleSnapshot(null, DIRECTORY);
		expect([...(first ?? [])]).toEqual([PEOPLE.maya]);
		const esiHere = DIRECTORY.map((x) =>
			x.xolacerProfileId === PEOPLE.esi ? { ...x, present: true } : x
		);
		const held = settleSnapshot(first, esiHere);
		expect(held).toBe(first);
		expect(rosterCards(esiHere, [], null, held).map((c) => c.name)).toEqual([
			"Maya",
			"Kojo",
			"Esi",
		]);
		expect(settleSnapshot(first, undefined)).toBeNull();
		const back = settleSnapshot(null, esiHere);
		expect(rosterCards(esiHere, [], null, back).map((c) => c.name)).toEqual([
			"Maya",
			"Esi",
			"Kojo",
		]);
	});
});
