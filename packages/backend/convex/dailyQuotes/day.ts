import {
	calendarDay,
	checkInDueAt,
	DAY_MS,
	HOUR_MS,
	plusDays,
	utcOf,
} from "../memory/eventPolicy";
import { SLOT_HOURS } from "./schedule";
import type { DailyQuoteSetting } from "./validators";

/** Noon of a UTC date: the middle of the quote's showing. */
const NOON_MS = 12 * HOUR_MS;

/**
 * The day a daily quote belongs to: its UTC date, `YYYY-MM-DD`. Every reader
 * of today's quotes (the app's `getToday`, the widget snapshot) keys on this,
 * so they agree on which quote is today's.
 */
export function quoteDay(at: number = Date.now()): string {
	return new Date(at).toISOString().slice(0, "YYYY-MM-DD".length);
}

/**
 * The day on their own calendar a daily quote is for (#1105): the day they
 * are handed it. A quote shows for its whole UTC date (`quoteDay`), which
 * spans two of their days anywhere but UTC, so:
 * - with the daily quote push on, the day its slot falls on inside that UTC
 *   date (Tokyo's 08:00 push of the 14th's quote lands on their 15th);
 * - else the day most of its showing falls on, their day at noon UTC of its
 *   date: that date from UTC−11 to UTC+11, the next day from UTC+12 on.
 * UTC without a time zone they set, or with one that is unknown.
 */
export function quoteCalendarDay(
	date: string,
	timezone: string | undefined,
	push: DailyQuoteSetting | undefined
): string {
	const starts = utcOf(date);
	// A pause turns it off (`enabled: false`), so on means it goes.
	if (push?.enabled) {
		// Their day either side of the UTC date, or that date itself.
		const handed = [-1, 0, 1]
			.map((days) => plusDays(date, days))
			.find((day) => {
				const at = checkInDueAt(day, timezone, SLOT_HOURS[push.slot]);
				return at >= starts && at < starts + DAY_MS;
			});
		if (handed) {
			return handed;
		}
	}
	return calendarDay(starts + NOON_MS, timezone);
}
