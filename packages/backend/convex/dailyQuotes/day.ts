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

const NOON_MS = 12 * HOUR_MS;

export function quoteDay(at: number): string {
	return new Date(at).toISOString().slice(0, "YYYY-MM-DD".length);
}

export function quoteCalendarDay(
	date: string,
	timezone: string | undefined,
	push: DailyQuoteSetting | undefined
): string {
	const starts = utcOf(date);
	if (push?.enabled) {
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
