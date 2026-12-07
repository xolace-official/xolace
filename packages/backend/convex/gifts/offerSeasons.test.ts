/**
 * The gifting seasons (#1035): which season, if any, a user's local day falls
 * in. Failure modes: a season opens a day early or closes a day late; Mother's
 * or Father's Day lands on the wrong Sunday in some year; a day outside every
 * season reads as one; December isn't the holiday window that lifts the stop
 * after two dismissals.
 */
import { describe, expect, it } from "vitest";
import { giftingSeasonOn } from "./offerSeasons";

describe("giftingSeasonOn", () => {
	it("runs the December holidays all of December, as the holiday window", () => {
		expect(giftingSeasonOn("2026-11-30")).toBeNull();
		expect(giftingSeasonOn("2026-12-01")).toEqual({
			holiday: true,
			key: "december_holidays:2026",
			season: "december_holidays",
		});
		expect(giftingSeasonOn("2026-12-31")?.season).toBe("december_holidays");
		expect(giftingSeasonOn("2027-01-01")).toBeNull();
	});

	it("runs World Mental Health Day for the week up to 10 October", () => {
		expect(giftingSeasonOn("2026-10-03")).toBeNull();
		expect(giftingSeasonOn("2026-10-04")).toEqual({
			holiday: false,
			key: "world_mental_health_day:2026",
			season: "world_mental_health_day",
		});
		expect(giftingSeasonOn("2026-10-10")?.season).toBe(
			"world_mental_health_day"
		);
		expect(giftingSeasonOn("2026-10-11")).toBeNull();
	});

	it("runs Mother's Day for the week up to the second Sunday of May", () => {
		// 10 May 2026 and 9 May 2027 are the second Sundays.
		expect(giftingSeasonOn("2026-05-03")).toBeNull();
		expect(giftingSeasonOn("2026-05-04")?.key).toBe("mothers_day:2026");
		expect(giftingSeasonOn("2026-05-10")?.season).toBe("mothers_day");
		expect(giftingSeasonOn("2026-05-11")).toBeNull();
		expect(giftingSeasonOn("2027-05-09")?.season).toBe("mothers_day");
		expect(giftingSeasonOn("2027-05-10")).toBeNull();
	});

	it("runs Father's Day for the week up to the third Sunday of June", () => {
		// 21 June 2026 and 20 June 2027 are the third Sundays.
		expect(giftingSeasonOn("2026-06-14")).toBeNull();
		expect(giftingSeasonOn("2026-06-15")).toEqual({
			holiday: false,
			key: "fathers_day:2026",
			season: "fathers_day",
		});
		expect(giftingSeasonOn("2026-06-21")?.season).toBe("fathers_day");
		expect(giftingSeasonOn("2026-06-22")).toBeNull();
		expect(giftingSeasonOn("2027-06-20")?.season).toBe("fathers_day");
	});

	it("is no season on an ordinary day", () => {
		expect(giftingSeasonOn("2026-03-15")).toBeNull();
		expect(giftingSeasonOn("2026-08-01")).toBeNull();
	});
});
