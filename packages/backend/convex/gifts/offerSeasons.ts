import { type Infer, v } from "convex/values";

/**
 * When the gift offer may show (#1035): just after the user sent a letter, a
 * few days after they paid for Plus or a credit pack, or once in a gifting
 * season. The paywall link, the pack sheet's link and the settings rows are
 * always there and aren't offers.
 */
export const giftOfferMomentValidator = v.union(
	v.literal("letter_sent"),
	v.literal("paid_recently"),
	v.literal("gifting_season")
);
export type GiftOfferMoment = Infer<typeof giftOfferMomentValidator>;

/**
 * The gifting seasons (#1035): server-side config, so adding or moving one
 * is a backend change and every app agrees at once. During a season the gift
 * offer may show once: on Today, where the app opens, or the first visit to
 * Letters or You (`gifts/offer.ts`).
 *
 * Read on the user's local day (their notification timezone). Mother's and
 * Father's Day differ by country; Xolace doesn't know a user's country, so
 * both follow the most widely kept date: the second Sunday of May and the
 * third Sunday of June (the US, Canada, much of Europe, Asia and Africa). A
 * user whose country keeps another day still sees it in that week.
 */
export const giftingSeasonValidator = v.union(
	v.literal("december_holidays"),
	v.literal("world_mental_health_day"),
	v.literal("mothers_day"),
	v.literal("fathers_day")
);
export type GiftingSeason = Infer<typeof giftingSeasonValidator>;

export interface SeasonOn {
	/** The December holidays: the window where two dismissals don't stop the offer. */
	holiday: boolean;
	/** One season in one year, so it shows once per season. */
	key: string;
	season: GiftingSeason;
}

/** A season tied to one day runs the week up to it, the day included. */
const WEEK_BEFORE = 6;
const MAY = 5;
const JUNE = 6;
const OCTOBER = 10;
const DECEMBER = 12;
const SUNDAY = 0;
const DAYS_IN_WEEK = 7;
const WMHD_DAY = 10;
const DECEMBER_LAST = 31;

interface Window {
	first: string;
	last: string;
}

interface SeasonRule {
	holiday: boolean;
	season: GiftingSeason;
	window: (year: number) => Window;
}

const day = (year: number, month: number, date: number): string =>
	new Date(Date.UTC(year, month - 1, date)).toISOString().slice(0, 10);

/** The `nth` Sunday of `month` (1-based), as a day of the month. */
function nthSunday(year: number, month: number, nth: number): number {
	const firstWeekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
	const firstSunday =
		1 + ((DAYS_IN_WEEK + SUNDAY - firstWeekday) % DAYS_IN_WEEK);
	return firstSunday + (nth - 1) * DAYS_IN_WEEK;
}

const weekUpTo = (year: number, month: number, date: number): Window => ({
	first: day(year, month, date - WEEK_BEFORE),
	last: day(year, month, date),
});

const GIFTING_SEASONS: readonly SeasonRule[] = [
	{
		holiday: true,
		season: "december_holidays",
		window: (year) => ({
			first: day(year, DECEMBER, 1),
			last: day(year, DECEMBER, DECEMBER_LAST),
		}),
	},
	{
		holiday: false,
		season: "world_mental_health_day",
		window: (year) => weekUpTo(year, OCTOBER, WMHD_DAY),
	},
	{
		holiday: false,
		season: "mothers_day",
		window: (year) => weekUpTo(year, MAY, nthSunday(year, MAY, 2)),
	},
	{
		holiday: false,
		season: "fathers_day",
		window: (year) => weekUpTo(year, JUNE, nthSunday(year, JUNE, 3)),
	},
];

/** The season `localDay` ("YYYY-MM-DD") falls in, or null. */
export function giftingSeasonOn(localDay: string): SeasonOn | null {
	const year = Number(localDay.slice(0, 4));
	for (const rule of GIFTING_SEASONS) {
		const { first, last } = rule.window(year);
		if (localDay >= first && localDay <= last) {
			return {
				holiday: rule.holiday,
				key: `${rule.season}:${year}`,
				season: rule.season,
			};
		}
	}
	return null;
}
