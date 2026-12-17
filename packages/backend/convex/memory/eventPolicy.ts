import type { MemoryItemEvent } from "./itemValidators";

const TRAILING_PUNCTUATION = /[.!\s]+$/;

// =============================================================
// UPCOMING EVENTS IN TIME (#1084, spec #1073): when an upcoming event
// expires, when it recurs, the day its event check-in is for and when that
// goes, and how near it is for the mirror and Talk. Pure. Dates are their
// calendar days, "YYYY-MM-DD", as extraction worked them out from the day of
// the session that told them.
//
// An `upcoming_event` item carries its day (`event.date`) and expires
// `EVENT_KEPT_DAYS` (3) days after it unless `recurs: "yearly"`. Extraction
// dates "Thursday" from the day the words read were said (`day`, in their
// notification time zone): a Talk's part holds one day's words, so a turn
// past midnight or in a reopened Talk starts the next part.
//
// Extraction gives each event a short `event.name` said to them ("your job
// interview"). The name is part of the item's writing, so extraction's
// identifier, address, full-name and do-not-record rules refuse an item over
// it. A push says the name only for Xolace Plus, and never when the name or
// sentence touches a loss, a breakup, their health or their care
// (`touchesCare`: `isSensitiveDate`, `isHealthSpecific`, a procedure, scan or
// clinic); see `sayableName` in memory/checkIns.ts.
// =============================================================

export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;

/** Days an upcoming event is kept after its date. */
export const EVENT_KEPT_DAYS = 3;

/** How far ahead an upcoming event is near enough for the mirror and Talk. */
export const EVENT_AHEAD_DAYS = 14;

/** The local hour an event check-in goes on its day. */
export const CHECK_IN_HOUR = 9;

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A date's year, month and day, when it is a day on the calendar. */
function partsOf(
	date: string
): { year: number; month: number; day: number } | null {
	const match = DATE.exec(date);
	if (!match) {
		return null;
	}
	const [year, month, day] = [match[1], match[2], match[3]].map(Number) as [
		number,
		number,
		number,
	];
	const at = new Date(Date.UTC(year, month - 1, day));
	return at.getUTCFullYear() === year &&
		at.getUTCMonth() === month - 1 &&
		at.getUTCDate() === day
		? { day, month, year }
		: null;
}

/**
 * An instant's calendar day, "YYYY-MM-DD", where they are: UTC without a
 * time zone they set, or with one that is unknown.
 */
export function calendarDay(at: number, timezone: string | undefined): string {
	try {
		return new Intl.DateTimeFormat("en-CA", {
			timeZone: timezone ?? "UTC",
		}).format(new Date(at));
	} catch {
		return new Date(at).toISOString().slice(0, 10);
	}
}

/** Whether `date` is "YYYY-MM-DD" and a day on the calendar. */
export const isEventDate = (date: string) => partsOf(date) !== null;

/** Midnight UTC of a calendar day. */
export function utcOf(date: string): number {
	const parts = partsOf(date);
	if (!parts) {
		throw new Error(`Not a calendar day: ${date}`);
	}
	return Date.UTC(parts.year, parts.month - 1, parts.day);
}

/** The UTC calendar day of a time. */
export const dateOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export const daysFrom = (from: string, to: string) =>
	Math.round((utcOf(to) - utcOf(from)) / DAY_MS);

/** The calendar day `days` after `date` (before it, when negative). */
export const plusDays = (date: string, days: number) =>
	dateOf(utcOf(date) + days * DAY_MS);

/**
 * When an upcoming event leaves every reader: the end of the third day after
 * its date, UTC, so within hours of it wherever they are. A yearly one never
 * expires.
 */
export function eventExpiresAt(event: MemoryItemEvent): number | undefined {
	return event.recurs === "yearly"
		? undefined
		: utcOf(event.date) + (EVENT_KEPT_DAYS + 1) * DAY_MS;
}

/** A yearly event's day in `year`: 29 February is the 28th in other years. */
function inYear(date: string, year: number): string {
	const parts = partsOf(date);
	if (!parts) {
		throw new Error(`Not a calendar day: ${date}`);
	}
	const lastDay = new Date(Date.UTC(year, parts.month, 0)).getUTCDate();
	return dateOf(Date.UTC(year, parts.month - 1, Math.min(parts.day, lastDay)));
}

/** The event's days, in order, from the year before `around` to the one after. */
function occurrencesAround(event: MemoryItemEvent, around: string): string[] {
	if (event.recurs !== "yearly") {
		return [event.date];
	}
	const year = Number(around.slice(0, 4));
	return [year - 1, year, year + 1].map((y) => inYear(event.date, y));
}

/**
 * The day an event check-in is for: the event's first day after the day they
 * told it and no earlier than today. None for an event told on its own day
 * (they are already talking about it) or past. A yearly one recurs: its next
 * day each time.
 */
export function checkInDate(
	event: MemoryItemEvent,
	toldOn: string,
	today: string
): string | null {
	const after = daysFrom(toldOn, today) >= 0 ? today : toldOn;
	return (
		occurrencesAround(event, after).find(
			(date) => daysFrom(toldOn, date) > 0 && daysFrom(today, date) >= 0
		) ?? null
	);
}

/**
 * The event's first day on or after `from`, or null once it has passed: a
 * one-off event's date, a yearly one's next. What a follow-up asks about
 * (#1107).
 */
export const nextOccurrence = (
	event: MemoryItemEvent,
	from: string
): string | null =>
	occurrencesAround(event, from).find((date) => daysFrom(from, date) >= 0) ??
	null;

/** Wall-clock parts of an instant in a time zone, or null for an unknown zone. */
function wallClock(at: number, timezone: string): number | null {
	try {
		const parts = Object.fromEntries(
			new Intl.DateTimeFormat("en-US", {
				day: "numeric",
				hour: "numeric",
				hourCycle: "h23",
				minute: "numeric",
				month: "numeric",
				timeZone: timezone,
				year: "numeric",
			})
				.formatToParts(new Date(at))
				.map((p) => [p.type, Number(p.value)])
		);
		return Date.UTC(
			parts.year,
			parts.month - 1,
			parts.day,
			parts.hour,
			parts.minute
		);
	} catch {
		return null;
	}
}

/** Corrections for a clock change between the guess and the time it names. */
const MAX_CORRECTIONS = 3;

/**
 * When an event check-in for `date` goes: {@link CHECK_IN_HOUR} in the
 * morning of that day where they are (or `hour`: an anticipated moment's,
 * #1087), UTC without a time zone they set.
 */
export function checkInDueAt(
	date: string,
	timezone: string | undefined,
	hour = CHECK_IN_HOUR
): number {
	const wanted = utcOf(date) + hour * HOUR_MS;
	if (!timezone) {
		return wanted;
	}
	let at = wanted;
	for (let i = 0; i < MAX_CORRECTIONS; i++) {
		const wall = wallClock(at, timezone);
		if (wall === null) {
			return wanted;
		}
		if (wall === wanted) {
			break;
		}
		at -= wall - wanted;
	}
	return at;
}

/** An event's day near today, and how many days from today it is. */
export interface NearOccurrence {
	date: string;
	days: number;
}

/**
 * The event's day nearest today, while it is near: from the days it is still
 * kept after it up to {@link EVENT_AHEAD_DAYS} ahead. A yearly one's this
 * time round. None otherwise.
 */
export function nearestOccurrence(
	event: MemoryItemEvent,
	today: string
): NearOccurrence | null {
	const near = occurrencesAround(event, today)
		.map((date) => ({ date, days: daysFrom(today, date) }))
		.filter(({ days }) => days >= -EVENT_KEPT_DAYS && days <= EVENT_AHEAD_DAYS);
	return near.sort((a, b) => Math.abs(a.days) - Math.abs(b.days))[0] ?? null;
}

const LONG_DATE = new Intl.DateTimeFormat("en-GB", {
	day: "numeric",
	month: "long",
	timeZone: "UTC",
	weekday: "long",
});

/** A calendar day in words: "Thursday 17 December". */
export const dayInWords = (date: string) =>
	LONG_DATE.format(new Date(utcOf(date))).replace(",", "");

/** A calendar day in words with its year: "Thursday 17 December 2026". */
export const dateInWords = (date: string) =>
	`${dayInWords(date)} ${date.slice(0, 4)}`;

/** How near an event is, in words: "today", "in 3 days, Thursday 17 December". */
export function whenOf({ date, days }: NearOccurrence): string {
	if (days === 0) {
		return "today";
	}
	if (days === 1) {
		return "tomorrow";
	}
	if (days === -1) {
		return "yesterday";
	}
	return days > 0
		? `in ${days} days, ${dayInWords(date)}`
		: `${-days} days ago, ${dayInWords(date)}`;
}

/** The note a moved event's words end with (#1111), and their full stop. */
const MOVED_NOTE = /\s*\(moved to [^)]*\)\.?$/;

/**
 * A moved event's words (#1111): the words they told it in, which may name
 * the day it was on, then the day they moved it to, so a reader never takes
 * the old day for the new. Moved again, the last note gives way.
 */
export const movedEventText = (text: string, date: string) =>
	`${text.replace(MOVED_NOTE, "").replace(TRAILING_PUNCTUATION, "")} (moved to ${dayInWords(date)}).`;
