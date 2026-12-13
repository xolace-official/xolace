import { describe, expect, it } from "vitest";
import { answersOf } from "./coming-back-model";
import {
	FIXTURE_EVENT_AFTER_ANCHOR,
	FIXTURE_EVENT_BEFORE_ANCHOR,
	FIXTURE_TOLD_ANCHOR,
	fixtureCard,
} from "./dev/fixtures";
import { dayInWords, dayOf, moveOf, utcDay } from "./event-move-model";

const MONDAY = new Date(2026, 10, 16, 21);

describe("moveOf", () => {
	it("offers an event's move from today to a year ahead, opening on its day", () => {
		expect(
			moveOf(fixtureCard("standard", FIXTURE_EVENT_BEFORE_ANCHOR), MONDAY)
		).toEqual({
			current: "2026-11-19",
			day: "2026-11-19",
			from: "2026-11-16",
			label: "It got moved",
			to: "2027-11-15",
		});
		expect(
			moveOf(fixtureCard("standard", FIXTURE_EVENT_AFTER_ANCHOR), MONDAY)?.day
		).toBe("2026-11-19");
	});

	it("opens on today once the event's day is behind them", () => {
		const after = new Date(2026, 10, 21, 9);
		expect(
			moveOf(fixtureCard("standard", FIXTURE_EVENT_AFTER_ANCHOR), after)
		).toMatchObject({ current: "2026-11-19", day: "2026-11-21" });
	});

	it("offers none without the server's It got moved, its day, or an event", () => {
		const { answers, ...rest } = FIXTURE_EVENT_BEFORE_ANCHOR;
		const yearly = { ...rest, answers: answers.filter((a) => a.response) };
		const undated = { ...FIXTURE_EVENT_BEFORE_ANCHOR, date: undefined };
		for (const anchor of [yearly, undated, FIXTURE_TOLD_ANCHOR, undefined]) {
			expect(moveOf(fixtureCard("standard", anchor), MONDAY)).toBeNull();
		}
		expect(moveOf(null, MONDAY)).toBeNull();
	});

	it("is never one of the answers a card offers", () => {
		const card = fixtureCard("standard", FIXTURE_EVENT_BEFORE_ANCHOR);
		expect(answersOf(card).map((a) => a.answer)).toEqual([
			"steady_enough",
			"nervous",
			"dreading_it",
		]);
	});
});

describe("days", () => {
	it("reads the device's day, and Material's UTC midnight as that day", () => {
		expect(dayOf(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
		expect(utcDay(new Date(Date.UTC(2026, 11, 22)))).toBe("2026-12-22");
	});

	it("says the day with its weekday", () => {
		const words = dayInWords("2026-12-22");
		expect(words).toContain("Tuesday");
		expect(words).toContain("22");
	});
});
