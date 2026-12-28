import { startOfDay } from "@/lib/date";

const DAY_MS = 24 * 60 * 60_000;

export const clockTime = (time: number) =>
	new Date(time).toLocaleTimeString(undefined, {
		hour: "numeric",
		minute: "2-digit",
	});

/** For a day that may be weeks away. */
export const dateAndTime = (time: number) =>
	new Date(time).toLocaleString(undefined, {
		day: "numeric",
		hour: "numeric",
		minute: "2-digit",
		month: "short",
	});

/** 0 for today. Rounded, since a day the clocks change is an hour short or long. */
export const daysAgo = (time: Date, now: Date) =>
	Math.round((startOfDay(now).getTime() - startOfDay(time).getTime()) / DAY_MS);
