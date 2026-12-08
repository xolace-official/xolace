// Credits as staff read them (#971). 1 credit = 1 talk second, and every
// credit number shows its talk minutes beside it, worded as the app words
// them (rounded down, never "≈ 0").

const SECONDS_PER_MINUTE = 60;

const COUNT = new Intl.NumberFormat("en-US");
const MINUTES = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
const USD = new Intl.NumberFormat("en-US", {
	currency: "USD",
	style: "currency",
});
const MONTH = new Intl.DateTimeFormat("en-GB", {
	month: "short",
	timeZone: "UTC",
	year: "numeric",
});
const DAY = new Intl.DateTimeFormat("en-GB", {
	day: "numeric",
	month: "short",
	timeZone: "UTC",
	year: "numeric",
});
const DATE_TIME = new Intl.DateTimeFormat("en-GB", {
	day: "numeric",
	hour: "2-digit",
	minute: "2-digit",
	month: "short",
	timeZone: "UTC",
	timeZoneName: "short",
	year: "numeric",
});

/** Whole talk minutes `credits` buys, by its size: "4 talk minutes". */
export function talkMinutesOf(credits: number) {
	const seconds = Math.abs(credits);
	const minutes = Math.floor(seconds / SECONDS_PER_MINUTE);
	if (seconds === 0) {
		return "no talk minutes";
	}
	if (minutes === 0) {
		return "under a talk minute";
	}
	return `${COUNT.format(minutes)} talk ${minutes === 1 ? "minute" : "minutes"}`;
}

/** A balance: "1,200 credits · 20 talk minutes". */
export function formatCredits(credits: number) {
	const noun = credits === 1 ? "credit" : "credits";
	return `${COUNT.format(credits)} ${noun} · ${talkMinutesOf(credits)}`;
}

/** A movement, signed: "+600 · 10 talk minutes", "−240 · 4 talk minutes". */
export function formatSignedCredits(credits: number) {
	let sign = "";
	if (credits > 0) {
		sign = "+";
	} else if (credits < 0) {
		sign = "−";
	}
	return `${sign}${COUNT.format(Math.abs(credits))} · ${talkMinutesOf(credits)}`;
}

/** Usage's talk minutes, to one decimal: "12,345.7". */
export const formatTalkMinutes = (minutes: number) => MINUTES.format(minutes);

export const formatUsd = (dollars: number) => USD.format(dollars);

/** "2026-10" → "Oct 2026": usage months are UTC. */
export function formatMonth(month: string) {
	const [year, oneBased] = month.split("-").map(Number);
	return MONTH.format(Date.UTC(year ?? 0, (oneBased ?? 1) - 1, 1));
}

/** "2026-11-01" → "1 Nov 2026": a calendar day, as written, in no zone. */
export function formatDay(day: string) {
	const [year, oneBased, date] = day.split("-").map(Number);
	return DAY.format(Date.UTC(year ?? 0, (oneBased ?? 1) - 1, date ?? 1));
}

/** A piece's chosen length: "30 s", "1 min", "3 min". */
export function formatPieceLength(seconds: number) {
	return seconds < SECONDS_PER_MINUTE
		? `${seconds} s`
		: `${MINUTES.format(seconds / SECONDS_PER_MINUTE)} min`;
}

const MS_PER_SECOND = 1000;
const TWO_DIGITS = 2;

/** How long a piece came back, to the second: "0:59", "3:00". */
export function formatPlayTime(ms: number) {
	const total = Math.round(ms / MS_PER_SECOND);
	const seconds = String(total % SECONDS_PER_MINUTE).padStart(TWO_DIGITS, "0");
	return `${Math.floor(total / SECONDS_PER_MINUTE)}:${seconds}`;
}

/** Fixed locale and zone so server and client render the same string. */
export const formatDateTime = (ms: number) => DATE_TIME.format(ms);
