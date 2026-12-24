import { describe, expect, it } from "vitest";
import {
	episodeKey,
	isCareful,
	NO_ITEMS,
	picksFor,
	rowsOf,
	shouldGreet,
} from "./coming-back-model";
import { FIXTURE_EVENT, fixtureCard, fixtureItems } from "./dev/fixtures";

describe("episodeKey", () => {
	it("is one per return when away, one per waiting set the next day", () => {
		const waiting = { card: fixtureCard(), event: FIXTURE_EVENT };
		expect(episodeKey("recent", 5, waiting)).toBe("away:5");
		expect(episodeKey("next", 5, waiting)).toBe(
			"next:fixture_card:fixture_event"
		);
		expect(episodeKey("next", 5, { card: null, event: null })).toBe("next::");
	});
});

describe("shouldGreet", () => {
	it("greets the next day only when something waits", () => {
		expect(shouldGreet("next", NO_ITEMS)).toBe(false);
		expect(shouldGreet("next", { ...NO_ITEMS, card: fixtureCard() })).toBe(
			true
		);
		expect(shouldGreet("next", { ...NO_ITEMS, event: FIXTURE_EVENT })).toBe(
			true
		);
		expect(
			shouldGreet("next", { ...NO_ITEMS, freeze: { days: 1, streak: 3 } })
		).toBe(true);
	});
});

describe("rowsOf", () => {
	it("puts an acute check-in first", () => {
		expect(rowsOf(fixtureItems({ tier: "acute" }), "greet")).toEqual([
			"ck",
			"fz",
			"pm",
		]);
	});
});

describe("the check-in", () => {
	it("offers two answers when acute, four otherwise", () => {
		expect(picksFor("acute")).toEqual(["still_here", "lighter"]);
		expect(picksFor("standard")).toHaveLength(4);
	});
	it("is careful when acute or from an escalation", () => {
		expect(isCareful(fixtureCard("acute"))).toBe(true);
		expect(isCareful({ ...fixtureCard(), escalationDerived: true })).toBe(true);
		expect(isCareful(fixtureCard("elevated"))).toBe(false);
	});
});
