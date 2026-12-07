/**
 * The gifting seasons (#1035): which season, if any, a user's local day falls
 * in. Failure modes: Mother's Day lands on the wrong Sunday in some year, so
 * the season opens or closes on the wrong day.
 */
import { describe, expect, it } from "vitest";
import { giftingSeasonOn } from "./offerSeasons";

describe("giftingSeasonOn", () => {
	it("runs Mother's Day for the week up to the second Sunday of May", () => {
		// 10 May 2026 and 9 May 2027 are the second Sundays.
		expect(giftingSeasonOn("2026-05-03")).toBeNull();
		expect(giftingSeasonOn("2026-05-04")?.key).toBe("mothers_day:2026");
		expect(giftingSeasonOn("2026-05-10")?.season).toBe("mothers_day");
		expect(giftingSeasonOn("2026-05-11")).toBeNull();
		expect(giftingSeasonOn("2027-05-09")?.season).toBe("mothers_day");
		expect(giftingSeasonOn("2027-05-10")).toBeNull();
	});
});
