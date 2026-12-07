import { WEEKS_BACK_MAX } from "@xolace/backend/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
	type DayDetail,
	detailLine,
	heldReadout,
	type IntensityDay,
	pagedOffset,
	peakIndex,
	relationTo,
	shortDate,
	weekStart,
} from "@/features/you/home/week/week-model";

const NAMES = [
	"Monday",
	"Tuesday",
	"Wednesday",
	"Thursday",
	"Friday",
	"Saturday",
	"Sunday",
];

function week(values: (number | null)[], today = 3): IntensityDay[] {
	return values.map((intensity, i) => ({
		dayName: NAMES[i],
		intensity,
		isToday: i === today,
		label: NAMES[i][0],
	}));
}
const BOARD = week([4.4, 7.6, 5.2, 3.1, null, null, null]);
const USUAL = { high: 5.6, low: 3.8, median: 4.7 };

describe("relationTo", () => {
	it("reads the band's range, not the line", () => {
		expect(relationTo(5.6, USUAL)).toBe("within");
		expect(relationTo(5.61, USUAL)).toBe("above");
		expect(relationTo(3.8, USUAL)).toBe("within");
		expect(relationTo(3.79, USUAL)).toBe("below");
		expect(relationTo(4, USUAL)).toBe("within");
	});
});

describe("peakIndex", () => {
	it("is the first highest day, or null on an empty week", () => {
		expect(peakIndex(BOARD)).toBe(1);
		expect(peakIndex(week([6, 6, null]))).toBe(0);
		expect(peakIndex(week([null, null]))).toBeNull();
	});
});

describe("dates", () => {
	const utc = (d: number, h = 0) => new Date(Date.UTC(2026, 10, d, h));

	describe.each([["America/New_York"], ["Australia/Sydney"], ["Asia/Kolkata"]])(
		"on a device in %s",
		(zone) => {
			const was = process.env.TZ;
			beforeAll(() => {
				process.env.TZ = zone;
			});
			afterAll(() => {
				process.env.TZ = was;
			});

			it("labels the server's week at the week boundary", () => {
				const nySunday = utc(23, 1);
				expect(weekStart(nySunday, 0)).toEqual(utc(23));
				expect(shortDate(weekStart(nySunday, 0), 0)).toBe("Mon 23 Nov");
				const sydneyMonday = utc(22, 20);
				expect(weekStart(sydneyMonday, 0)).toEqual(utc(16));
				expect(shortDate(weekStart(sydneyMonday, 0), 6)).toBe("Sun 22 Nov");
				expect(shortDate(weekStart(sydneyMonday, -1), 0)).toBe("Mon 9 Nov");
			});
		}
	);
});

describe("pagedOffset", () => {
	it("pages from the week shown, never past this week", () => {
		expect(pagedOffset({ by: -1, earliest: false, shown: 0 })).toBe(-1);
		expect(pagedOffset({ by: 1, earliest: false, shown: -3 })).toBe(-2);
		expect(pagedOffset({ by: 1, earliest: false, shown: 0 })).toBe(0);
	});

	it("stops at the earliest week and at the server's limit", () => {
		expect(pagedOffset({ by: -1, earliest: true, shown: -4 })).toBe(-4);
		expect(
			pagedOffset({ by: -1, earliest: false, shown: -WEEKS_BACK_MAX })
		).toBe(-WEEKS_BACK_MAX);
		expect(pagedOffset({ by: -1, earliest: false, shown: -51 })).toBe(-52);
	});
});

describe("heldReadout", () => {
	const start = new Date(Date.UTC(2026, 10, 9));

	it("says no second line for a day without moments, whatever it carries", () => {
		const days = BOARD.map((d, i) => (i === 5 ? { ...d, detail: TUESDAY } : d));
		expect(
			heldReadout({ days, index: 5, start, todayIndex: 3, usual: USUAL })
				.caption
		).toBeNull();
	});
});

const TUESDAY: DayDetail = {
	ended: "lighter",
	moments: 2,
	topDomain: "work",
	topEmotion: "overwhelm",
};

describe("detailLine", () => {
	it("hides on a day with a bar but no detail (the read cap cut it) or no moments", () => {
		expect(detailLine(undefined)).toBeNull();
		expect(detailLine({ ...TUESDAY, moments: 0 })).toBeNull();
	});

	it("skips a domain it has no name for", () => {
		expect(detailLine({ ...TUESDAY, topDomain: "constructor" })).toBe(
			"2 moments · Overwhelm · ended lighter"
		);
	});
});
