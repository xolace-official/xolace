import type { MemoryItemEvent } from "./itemValidators";

const TRAILING_PUNCTUATION = /[.!\s]+$/;

export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;

export const EVENT_KEPT_DAYS = 3;

export const EVENT_AHEAD_DAYS = 14;

export const CHECK_IN_HOUR = 9;

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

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

export function calendarDay(at: number, timezone: string | undefined): string {
	try {
		return new Intl.DateTimeFormat("en-CA", {
			timeZone: timezone ?? "UTC",
		}).format(new Date(at));
	} catch {
		return new Date(at).toISOString().slice(0, 10);
	}
}

export const isEventDate = (date: string) => partsOf(date) !== null;

export function utcOf(date: string): number {
	const parts = partsOf(date);
	if (!parts) {
		throw new Error(`Not a calendar day: ${date}`);
	}
	return Date.UTC(parts.year, parts.month - 1, parts.day);
}

export const dateOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export const daysFrom = (from: string, to: string) =>
	Math.round((utcOf(to) - utcOf(from)) / DAY_MS);

export const plusDays = (date: string, days: number) =>
	dateOf(utcOf(date) + days * DAY_MS);

export function eventExpiresAt(event: MemoryItemEvent): number | undefined {
	return event.recurs === "yearly"
		? undefined
		: utcOf(event.date) + (EVENT_KEPT_DAYS + 1) * DAY_MS;
}

function inYear(date: string, year: number): string {
	const parts = partsOf(date);
	if (!parts) {
		throw new Error(`Not a calendar day: ${date}`);
	}
	const lastDay = new Date(Date.UTC(year, parts.month, 0)).getUTCDate();
	return dateOf(Date.UTC(year, parts.month - 1, Math.min(parts.day, lastDay)));
}

function occurrencesAround(event: MemoryItemEvent, around: string): string[] {
	if (event.recurs !== "yearly") {
		return [event.date];
	}
	const year = Number(around.slice(0, 4));
	return [year - 1, year, year + 1].map((y) => inYear(event.date, y));
}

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

export const nextOccurrence = (
	event: MemoryItemEvent,
	from: string
): string | null =>
	occurrencesAround(event, from).find((date) => daysFrom(from, date) >= 0) ??
	null;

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

const MAX_CORRECTIONS = 3;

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

export interface NearOccurrence {
	date: string;
	days: number;
}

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

export const dayInWords = (date: string) =>
	LONG_DATE.format(new Date(utcOf(date))).replace(",", "");

export const dateInWords = (date: string) =>
	`${dayInWords(date)} ${date.slice(0, 4)}`;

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

const MOVED_NOTE = /\s*\(moved to [^)]*\)\.?$/;

export const movedEventText = (text: string, date: string) =>
	`${text.replace(MOVED_NOTE, "").replace(TRAILING_PUNCTUATION, "")} (moved to ${dayInWords(date)}).`;
