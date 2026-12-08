const PARTS = {
	full: { day: "numeric", month: "long", year: "numeric" },
	long: { day: "numeric", month: "long" },
	short: { day: "numeric", month: "short" },
} as const satisfies Record<string, Intl.DateTimeFormatOptions>;

/** "1 Dec" (short), "1 December" (long) or "1 December 2026" (full). */
export type DayStyle = keyof typeof PARTS;

/** Formats the day an instant falls on in `timeZone` (the device's by default). */
export const dayFormat = (style: DayStyle, timeZone?: string) =>
	new Intl.DateTimeFormat("en-GB", { ...PARTS[style], timeZone });

const UTC_DAY = {
	full: dayFormat("full", "UTC"),
	long: dayFormat("long", "UTC"),
	short: dayFormat("short", "UTC"),
};

/** Formats a local date ("YYYY-MM-DD"): read as UTC, so no timezone shifts it. */
export const formatLocalDate = (date: string, style: DayStyle) =>
	UTC_DAY[style].format(new Date(`${date}T00:00:00Z`));
