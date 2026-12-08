import { describe, expect, it } from "vitest";
import {
	cellState,
	indexHistory,
	todayIn,
} from "@/features/you/home/days-model";
import { FIXTURE_TODAY, fixtureHistory } from "@/features/you/home/dev/history";

const regular = indexHistory(fixtureHistory("regular"), FIXTURE_TODAY);

describe("the board's history", () => {
	it("keeps frozen days out of the count", () => {
		expect(cellState("2026-09-26", regular)).toBe("frozen");
		expect(regular.daysShowedUp).toBe(fixtureHistory("regular").days.length);
	});
});

describe("todayIn", () => {
	it("keys today in the stored zone, falling back to UTC", () => {
		const noonUtc = Date.UTC(2026, 10, 12, 12);
		expect(todayIn("Pacific/Kiritimati", noonUtc)).toBe("2026-11-13");
		expect(todayIn("Not/AZone", noonUtc)).toBe("2026-11-12");
	});
});
