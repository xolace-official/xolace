import { describe, expect, it } from "vitest";
import { at, card, message } from "../dev/fixtures";
import { placed } from "./place";

const placesOf = (items: Parameters<typeof placed>[0]) =>
	placed(items).map(({ place }) => place);

describe("an item's place in the thread", () => {
	const older = message(1, false, "older", at(1, 20));
	const first = message(2, true, "first", at(0, 20));
	const second = message(3, false, "second", at(0, 20));
	const third = message(4, false, "third", at(0, 21));

	it("goes by the page, for two written in the same millisecond too", () => {
		const [last = 0, middle = 0, top = 0] = placesOf([third, second, first]);
		expect(last).toBeGreaterThan(middle);
		expect(middle).toBeGreaterThan(top);
	});

	it("doesn't move as an older page loads", () => {
		const items = [third, second, first];
		expect(placesOf([...items, older]).slice(0, 3)).toEqual(placesOf(items));
	});

	it("is between its neighbours' for a message let through late, which don't move", () => {
		const [below, above] = placesOf([third, first]);
		const places = placesOf([third, second, first]);
		expect([places[0], places[2]]).toEqual([below, above]);
		expect(places[1]).toBeGreaterThan(above ?? 0);
		expect(places[1]).toBeLessThan(below ?? 0);
	});

	it("is its message's for a card, though it came after what was written next", () => {
		const late = card(second, { kind: "xolacer_crisis_guide" }, at(0, 22));
		const places = placesOf([third, late, second]);
		expect(places[1]).toBe(places[2]);
		expect(places[0]).toBeGreaterThan(places[1] ?? 0);
	});

	it("stays where it was for a card whose message an edit has replaced", () => {
		const beside = card(second, { kind: "xolacer_crisis_guide" }, at(0, 22));
		const [, before] = placesOf([third, beside, second, older]);
		const [, after] = placesOf([third, beside, older]);
		expect(after).toBe(before);
	});
});
