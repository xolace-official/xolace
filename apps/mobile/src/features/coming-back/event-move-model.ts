import type { WaitingCard } from "./coming-back-model";

/** How far ahead the picker goes: inside the server's year, whatever their time zone. */
const AHEAD_DAYS = 364;
const DAY = "YYYY-MM-DD".length;

/** What It got moved offers (#1111): the day the picker opens on, and its range. */
export type EventMove = {
	/** The answer's label, as the server sent it. */
	label: string;
	/** The event's day now: picking it again changes nothing. */
	current: string;
	/** Where the picker starts: the event's day, held inside the range. */
	day: string;
	from: string;
	to: string;
};

const pad = (n: number) => String(n).padStart(2, "0");

/** The device's calendar day of `at`, as `YYYY-MM-DD`. */
export const dayOf = (at: Date): string =>
	`${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;

/** A `YYYY-MM-DD` day at local midnight, for a picker that reads local time. */
export function localDate(day: string): Date {
	const [year = 0, month = 1, date = 1] = day.split("-").map(Number);
	return new Date(year, month - 1, date);
}

/** A `YYYY-MM-DD` day at UTC midnight, as Material's picker counts days. */
export const utcDate = (day: string): Date => new Date(`${day}T00:00:00Z`);

/** The day Material's picker reports, which it gives as UTC midnight. */
export const utcDay = (at: Date): string => at.toISOString().slice(0, DAY);

/** "Tuesday 22 December", in their language. */
export const dayInWords = (day: string): string =>
	utcDate(day).toLocaleDateString(undefined, {
		day: "numeric",
		month: "long",
		timeZone: "UTC",
		weekday: "long",
	});

/**
 * The move a check-in offers: only an event's, and only while the server
 * offers It got moved (never for a yearly event) with the day it is on. It
 * runs from today, so a day can't be picked behind them, to a year ahead.
 */
export function moveOf(
	card: Pick<WaitingCard, "anchor"> | null,
	now: Date
): EventMove | null {
	const anchor = card?.anchor;
	const moved = anchor?.answers.find((a) => a.answer === "moved");
	if (!(anchor?.kind === "event" && anchor.date && moved)) {
		return null;
	}
	const from = dayOf(now);
	const to = dayOf(
		new Date(now.getFullYear(), now.getMonth(), now.getDate() + AHEAD_DAYS)
	);
	let day = anchor.date;
	if (day < from) {
		day = from;
	} else if (day > to) {
		day = to;
	}
	return { current: anchor.date, day, from, label: moved.label, to };
}
