import { describe, expect, it } from "vitest";
import type { MemoryItemMoment } from "./itemValidators";
import {
	ANTICIPATED_SIGHTINGS,
	awaitsSightings,
	isMomentNow,
	momentEventCheckInContent,
	momentEventCheckInDate,
	momentHour,
	momentOf,
	seenAgain,
} from "./momentPolicy";

const QUESTION_MARK = /\?/;

const SUNDAY_EVENINGS: MemoryItemMoment = {
	every: "week",
	on: 0,
	part: "evening",
};
/** Monday 14 December 2026. */
const MONDAY = "2026-12-14";

describe("an anticipated moment needs three sightings (#1087)", () => {
	it.each([
		[1, true],
		[2, true],
		[ANTICIPATED_SIGHTINGS, false],
		[5, false],
	])("seen %i times, it still waits: %s", (sightings, waits) => {
		expect(awaitsSightings({ sightings, type: "anticipated_moment" })).toBe(
			waits
		);
	});

	it("holds back no other type", () => {
		expect(awaitsSightings({ sightings: 1, type: "fact" })).toBe(false);
	});

	it("counts each round once: one week, month or year is one sighting", () => {
		const sundays = { every: "week", on: 0 } as const;
		const first = seenAgain(sundays, undefined, "2026-12-13");
		expect(first).toEqual({ counts: true, seenOn: ["2026-12-13"] });
		// Sunday's dread again on Monday, Tuesday and Wednesday: the same week.
		expect(seenAgain(sundays, ["2026-12-07"], "2026-12-09")).toEqual({
			counts: false,
			seenOn: ["2026-12-09"],
		});
		expect(seenAgain(sundays, ["2026-12-13"], "2026-12-06")).toEqual({
			counts: true,
			seenOn: ["2026-12-06", "2026-12-13"],
		});
		const rent = { every: "month", on: 1 } as const;
		expect(seenAgain(rent, ["2026-12-01"], "2026-12-28").counts).toBe(false);
		expect(seenAgain(rent, ["2026-12-01"], "2027-01-01").counts).toBe(true);
		const exams = { every: "year", on: 5 } as const;
		expect(seenAgain(exams, ["2026-05-03"], "2026-05-30").counts).toBe(false);
		expect(seenAgain(exams, ["2026-05-03"], "2027-05-04").counts).toBe(true);
	});

	it("keeps counting past the rounds it keeps", () => {
		const sundays = { every: "week", on: 0 } as const;
		let seenOn: string[] | undefined;
		for (let week = 0; week < 20; week++) {
			const next = seenAgain(
				sundays,
				seenOn,
				new Date(Date.UTC(2026, 0, 4 + 7 * week)).toISOString().slice(0, 10)
			);
			expect(next.counts).toBe(true);
			({ seenOn } = next);
		}
		expect(seenOn).toHaveLength(12);
		expect(seenOn?.at(-1)).toBe("2026-05-17");
	});
});

describe("when an anticipated moment comes round", () => {
	it.each([
		[{ every: "week", on: 0 }, true],
		[{ every: "week", on: 6, part: "night" }, true],
		[{ every: "week", on: 7 }, false],
		[{ every: "month", on: 31 }, true],
		[{ every: "month", on: 0 }, false],
		[{ every: "year", on: 5 }, true],
		[{ every: "year", on: 13 }, false],
		[{ every: "week", on: 1.5 }, false],
		[{ every: "day", on: 1 }, false],
		[{ every: "week", on: 0, part: "dawn" }, false],
		[{ date: "2026-03-03" }, false],
	])("%j is a moment: %s", (value, valid) => {
		expect(momentOf(value) !== null).toBe(valid);
	});

	it("checks in on its next weekday", () => {
		expect(
			momentEventCheckInDate(
				{ moment: SUNDAY_EVENINGS, seenOn: ["2026-12-13"] },
				MONDAY
			)
		).toBe("2026-12-20");
	});

	it("checks in on a monthly day, the last day of a shorter month", () => {
		expect(
			momentEventCheckInDate(
				{ moment: { every: "month", on: 31 }, seenOn: ["2027-01-31"] },
				"2027-02-01"
			)
		).toBe("2027-02-28");
	});

	it("checks in on the first of its season's month", () => {
		expect(
			momentEventCheckInDate(
				{ moment: { every: "year", on: 5 }, seenOn: ["2026-05-20"] },
				"2027-01-10"
			)
		).toBe("2027-05-01");
	});

	it("never checks in for a recurrence not seen lately", () => {
		// Last seen seven weeks before the next Sunday.
		expect(
			momentEventCheckInDate(
				{ moment: SUNDAY_EVENINGS, seenOn: ["2026-11-01"] },
				MONDAY
			)
		).toBeNull();
	});

	it("leaves a fortnight after its last check-in", () => {
		expect(
			momentEventCheckInDate(
				{
					lastCheckIn: "2026-12-13",
					moment: SUNDAY_EVENINGS,
					seenOn: ["2026-12-13"],
				},
				MONDAY
			)
		).toBe("2026-12-27");
	});

	it("is around now on its day, and through the first week of its season", () => {
		expect(isMomentNow(SUNDAY_EVENINGS, "2026-12-13")).toBe(true);
		expect(isMomentNow(SUNDAY_EVENINGS, MONDAY)).toBe(false);
		expect(isMomentNow({ every: "year", on: 5 }, "2027-05-06")).toBe(true);
		expect(isMomentNow({ every: "year", on: 5 }, "2027-05-20")).toBe(false);
	});

	it("goes at the hour of its part of the day, inside their reach", () => {
		expect(momentHour(SUNDAY_EVENINGS, undefined)).toBe(18);
		expect(momentHour({ every: "week", on: 0 }, undefined)).toBe(9);
		expect(momentHour(SUNDAY_EVENINGS, {})).toBe(18);
		expect(
			momentHour(
				{ every: "week", on: 0, part: "night" },
				{ quietWindow: { dontReachAfter: 19, dontReachBefore: 8 } }
			)
		).toBe(19);
		expect(
			momentHour(
				{ every: "week", on: 1, part: "morning" },
				{ quietWindow: { dontReachAfter: 21, dontReachBefore: 10 } }
			)
		).toBe(10);
	});
});

/** What the wording rule forbids: a prediction, a diagnosis, knowing how they feel. */
const PREDICTS =
	/\b(?:knew|know you|you'll|you will|always|going to|bound to|struggle|hard|depress|anxi|trigger)/i;

describe("an anticipated moment's check-in, on the lock screen", () => {
	const moments: MemoryItemMoment[] = [
		SUNDAY_EVENINGS,
		{ every: "week", on: 1, part: "morning" },
		{ every: "week", on: 5 },
		{ every: "month", on: 1, part: "afternoon" },
		{ every: "year", on: 5, part: "night" },
	];

	it.each(moments)("asks tentatively and never predicts: %j", (moment) => {
		const { body } = momentEventCheckInContent(moment);
		expect(body).toMatch(QUESTION_MARK);
		expect(body).not.toMatch(PREDICTS);
	});

	it("names only when, never what", () => {
		expect(momentEventCheckInContent(SUNDAY_EVENINGS).body).toBe(
			"Sunday evenings have come up a few times. How’s tonight sitting with you? I’m here if you want to talk."
		);
		expect(momentEventCheckInContent({ every: "month", on: 1 }).body).toBe(
			"This time of the month has come up a few times. How’s today sitting with you? I’m here if you want to talk."
		);
	});
});
