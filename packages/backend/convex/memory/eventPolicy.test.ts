import { describe, expect, it } from "vitest";
import {
	checkInDate,
	checkInDueAt,
	eventExpiresAt,
	isEventDate,
	nearestOccurrence,
	whenOf,
} from "./eventPolicy";

describe("an upcoming event's date", () => {
	it.each([
		["2026-12-17", true],
		["2028-02-29", true],
		["2027-02-29", false],
		["2026-13-01", false],
		["2026-12-32", false],
		["17/12/2026", false],
		["Thursday", false],
	])("%s is a day on the calendar: %s", (date, real) => {
		expect(isEventDate(date)).toBe(real);
	});
});

describe("how long an upcoming event is kept", () => {
	it("is kept until three days after its date", () => {
		expect(eventExpiresAt({ date: "2026-12-17" })).toBe(Date.UTC(2026, 11, 21));
	});

	it("never expires when they said it comes every year", () => {
		expect(
			eventExpiresAt({ date: "2026-03-03", recurs: "yearly" })
		).toBeUndefined();
	});
});

describe("the day an event check-in is for", () => {
	it("is the event's day, when it comes after the day they told", () => {
		expect(
			checkInDate({ date: "2026-12-17" }, "2026-12-14", "2026-12-14")
		).toBe("2026-12-17");
	});

	it("is none for an event told on its own day, or already past", () => {
		expect(
			checkInDate({ date: "2026-12-14" }, "2026-12-14", "2026-12-14")
		).toBeNull();
		expect(
			checkInDate({ date: "2026-12-17" }, "2026-12-10", "2026-12-18")
		).toBeNull();
	});

	it("is next year's for a yearly date told on the day", () => {
		expect(
			checkInDate(
				{ date: "2026-03-03", recurs: "yearly" },
				"2026-03-03",
				"2026-03-03"
			)
		).toBe("2027-03-03");
	});

	it("recurs each year after the last", () => {
		const yearly = { date: "2026-03-03", recurs: "yearly" } as const;
		expect(checkInDate(yearly, "2027-03-03", "2027-03-03")).toBe("2028-03-03");
		// A backfill reading an old session still finds the next one.
		expect(checkInDate(yearly, "2025-11-01", "2026-12-12")).toBe("2027-03-03");
	});

	it("falls on 28 February in a year with no 29th", () => {
		expect(
			checkInDate(
				{ date: "2028-02-29", recurs: "yearly" },
				"2028-02-29",
				"2028-03-01"
			)
		).toBe("2029-02-28");
	});
});

describe("when an event check-in goes", () => {
	it("is nine in the morning of the day, in their time zone", () => {
		expect(checkInDueAt("2026-12-17", "America/New_York")).toBe(
			Date.UTC(2026, 11, 17, 14)
		);
		expect(checkInDueAt("2026-12-17", "Pacific/Kiritimati")).toBe(
			Date.UTC(2026, 11, 16, 19)
		);
	});

	it("is nine UTC without a time zone, or with one that is unknown", () => {
		expect(checkInDueAt("2026-12-17", undefined)).toBe(
			Date.UTC(2026, 11, 17, 9)
		);
		expect(checkInDueAt("2026-12-17", "Not/AZone")).toBe(
			Date.UTC(2026, 11, 17, 9)
		);
	});
});

describe("an event as the mirror and Talk hear of it", () => {
	it("is the closest one in the days around today", () => {
		expect(nearestOccurrence({ date: "2026-12-17" }, "2026-12-14")).toEqual({
			date: "2026-12-17",
			days: 3,
		});
		expect(nearestOccurrence({ date: "2026-12-12" }, "2026-12-14")).toEqual({
			date: "2026-12-12",
			days: -2,
		});
	});

	it("is none once it is past, or still weeks away", () => {
		expect(nearestOccurrence({ date: "2026-12-10" }, "2026-12-14")).toBeNull();
		expect(nearestOccurrence({ date: "2027-01-20" }, "2026-12-14")).toBeNull();
	});

	it("is this year's for a yearly date", () => {
		expect(
			nearestOccurrence({ date: "2019-12-15", recurs: "yearly" }, "2026-12-14")
		).toEqual({ date: "2026-12-15", days: 1 });
		expect(
			nearestOccurrence({ date: "2019-12-13", recurs: "yearly" }, "2026-12-14")
		).toEqual({ date: "2026-12-13", days: -1 });
	});

	it.each([
		[0, "2026-12-14", "today"],
		[1, "2026-12-15", "tomorrow"],
		[-1, "2026-12-13", "yesterday"],
		[3, "2026-12-17", "in 3 days, Thursday 17 December"],
		[-2, "2026-12-12", "2 days ago, Saturday 12 December"],
	])("says %i days away as %s", (days, date, said) => {
		expect(whenOf({ date, days })).toBe(said);
	});
});
