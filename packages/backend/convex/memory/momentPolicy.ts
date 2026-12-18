import type { Doc } from "../_generated/dataModel";
import {
	CHECK_IN_HOUR,
	daysFrom,
	isEventDate,
	plusDays,
	utcOf,
} from "./eventPolicy";
import type {
	MemoryItemDayPart,
	MemoryItemMoment,
	MemoryItemType,
} from "./itemValidators";

// =============================================================
// ANTICIPATED MOMENTS IN TIME (#1087, spec #1073): when a time that keeps
// coming back as hard for someone (Sunday evenings, the first of the month,
// exam season) is a moment at all, when it comes round, when Xolace checks
// in around it, and what the lock screen may say. Pure. Dates are their
// calendar days, "YYYY-MM-DD".
//
// - A moment is Xolace's guess, and one only from its third sighting, each
//   in a round of its own (a week, a month, a year): Sunday's dread talked
//   about on Monday, Tuesday and Wednesday is one sighting.
// - Its event check-in goes only while it is still coming up: seen within a
//   few of its rounds. A backfill's old recurrence makes no check-in.
// - Once a fortnight at most per moment; `checkIns.ts` adds once a week at
//   most across all of a user's moments.
// - The lock screen says when, never what, and asks; it never predicts.
//
// An `anticipated_moment` item is always an inference with a `moment`
// (`every` week, month or year, `on` which day, an optional `part` of the
// day). Extraction never keeps one about a sensitive date (`isSensitiveDate`
// in memory/itemPolicy.ts) or health. However it is worded, a repeat that
// comes round alike is the same moment (declined and forgotten ones
// included, so they stay off). It counts once a round (`seenAgain`; `seenOn`
// keeps its newest day in each), and the gate's `itemInReach` holds it back
// until its third (`ANTICIPATED_SIGHTINGS`): stored and shown to admins, held
// by no reader. From then each sighting plans its event check-in at its
// part's hour inside their quiet window, while `momentFresh`.
//
// The push is a template that names the time, never the topic
// (`momentEventCheckInContent`), and stands down as `moment_passed` once
// three hours past its hour (`MOMENT_STALE_MS` in memory/checkIns.ts, as the
// sweep). The mirror, Talk and Telegram get an "around now" block on its day,
// while it is fresh, with their words, the tool that fits it best and the
// wording rule (tentative, never a prediction). It stays a guess on What
// Xolace remembers even once confirmed; declining it (`checksIn` on the item,
// "Don't check in" on mobile) turns its check-ins off for good. Old builds
// show it as any guess under What weighs on you.
// =============================================================

/** Sightings, each in a round of its own, before a recurrence is a moment. */
export const ANTICIPATED_SIGHTINGS = 3;

/** Rounds of evidence kept on a moment (its newest day in each): to age it. */
const SEEN_ROUNDS_KEPT = 12;

/** A moment's event check-ins fall no nearer together than this. */
export const MOMENT_GAP_DAYS = 14;

/** A user's event check-ins for moments fall at least this far apart. */
export const USER_MOMENT_GAP_DAYS = 7;

/** How far ahead a moment's next day is looked for: a year holds every round. */
const DAYS_SEARCHED = 366;

/**
 * How long after its last sighting a moment is still coming up: about six
 * of its weeks, three months, or a year and a bit.
 */
const FRESH_DAYS: Record<MemoryItemMoment["every"], number> = {
	month: 100,
	week: 42,
	year: 400,
};

/** How long a season stays around now for the readers: its first week. */
const SEASON_DAYS = 7;

/** The local hour each part of the day checks in at. */
const PART_HOUR: Record<MemoryItemDayPart, number> = {
	afternoon: 14,
	evening: 18,
	morning: 9,
	night: 20,
};

const WEEKDAYS = [
	"Sunday",
	"Monday",
	"Tuesday",
	"Wednesday",
	"Thursday",
	"Friday",
	"Saturday",
] as const;

const PARTS = new Set<unknown>(["morning", "afternoon", "evening", "night"]);
const EVERY = new Set<unknown>(["week", "month", "year"]);
/** The lowest and highest `on` of each recurrence: a weekday (0 is Sunday), a day, a month. */
const ON_MIN: Record<MemoryItemMoment["every"], number> = {
	month: 1,
	week: 0,
	year: 1,
};
const ON_MAX: Record<MemoryItemMoment["every"], number> = {
	month: 31,
	week: 6,
	year: 12,
};

/**
 * Whether an item still waits for sightings: an anticipated moment seen in
 * fewer than {@link ANTICIPATED_SIGHTINGS} rounds is no moment yet, and no
 * reader holds it. Any other item never waits here.
 */
export const awaitsSightings = (
	item: Pick<Doc<"memory_items">, "sightings"> & { type: MemoryItemType }
) =>
	item.type === "anticipated_moment" && item.sightings < ANTICIPATED_SIGHTINGS;

/**
 * The round of a moment a day falls in: its week (from Monday), its month or
 * its year. One sighting a round.
 */
function roundOf(moment: MemoryItemMoment, day: string): string {
	if (moment.every === "month") {
		return day.slice(0, 7);
	}
	if (moment.every === "year") {
		return day.slice(0, 4);
	}
	const weekday = new Date(utcOf(day)).getUTCDay();
	return plusDays(day, -((weekday + 6) % 7));
}

/**
 * A moment seen on `day`: whether that is a new sighting (a round not seen
 * before), and the days it keeps, its newest day in each of its newest
 * rounds, oldest first.
 */
export function seenAgain(
	moment: MemoryItemMoment,
	seenOn: string[] | undefined,
	day: string
): { counts: boolean; seenOn: string[] } {
	const byRound = new Map<string, string>();
	for (const d of [...(seenOn ?? []).filter(isEventDate), day].sort()) {
		byRound.set(roundOf(moment, d), d);
	}
	const known = new Set(
		(seenOn ?? []).filter(isEventDate).map((d) => roundOf(moment, d))
	);
	return {
		counts: !known.has(roundOf(moment, day)),
		seenOn: [...byRound.values()].sort().slice(-SEEN_ROUNDS_KEPT),
	};
}

/** A moment from a model's reply or a store, or null when it is not one. */
export function momentOf(value: unknown): MemoryItemMoment | null {
	if (typeof value !== "object" || value === null) {
		return null;
	}
	const m = value as Record<string, unknown>;
	if (!EVERY.has(m.every)) {
		return null;
	}
	const every = m.every as MemoryItemMoment["every"];
	const { on } = m;
	if (
		!(typeof on === "number" && Number.isInteger(on)) ||
		on < ON_MIN[every] ||
		on > ON_MAX[every] ||
		(m.part !== undefined && !PARTS.has(m.part))
	) {
		return null;
	}
	return {
		every,
		on,
		...(m.part === undefined ? {} : { part: m.part as MemoryItemDayPart }),
	};
}

/** Whether `date` is a day the moment checks in on. */
function isCheckInDay(moment: MemoryItemMoment, date: string): boolean {
	const at = new Date(utcOf(date));
	switch (moment.every) {
		case "week":
			return at.getUTCDay() === moment.on;
		case "month": {
			const last = new Date(
				Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 0)
			).getUTCDate();
			return at.getUTCDate() === Math.min(moment.on, last);
		}
		default:
			return at.getUTCMonth() + 1 === moment.on && at.getUTCDate() === 1;
	}
}

/** The moment's first check-in day on or after `from`. */
function nextDay(moment: MemoryItemMoment, from: string): string {
	for (let i = 0; i <= DAYS_SEARCHED; i++) {
		const date = plusDays(from, i);
		if (isCheckInDay(moment, date)) {
			return date;
		}
	}
	throw new Error(`No day for moment ${JSON.stringify(moment)}`);
}

/** Whether the moment was seen recently enough, on `date`, to still come up. */
export function momentFresh(
	moment: MemoryItemMoment,
	seenOn: string[] | undefined,
	date: string
): boolean {
	const last = (seenOn ?? []).filter(isEventDate).sort().at(-1);
	return last !== undefined && daysFrom(last, date) <= FRESH_DAYS[moment.every];
}

/**
 * The day of a moment's next event check-in: its first round from today (or a
 * fortnight after its last check-in, whichever is later) while it is still
 * coming up then. None once it hasn't been seen for a few rounds.
 */
export function momentEventCheckInDate(
	planned: {
		moment: MemoryItemMoment;
		seenOn?: string[];
		/** The day of its last check-in. */
		lastCheckIn?: string;
	},
	today: string
): string | null {
	const gapEnds = planned.lastCheckIn
		? plusDays(planned.lastCheckIn, MOMENT_GAP_DAYS)
		: today;
	const date = nextDay(planned.moment, gapEnds > today ? gapEnds : today);
	return momentFresh(planned.moment, planned.seenOn, date) ? date : null;
}

/**
 * Whether the moment is around now, for the mirror and Talk: its day, or a
 * season's first week.
 */
export function isMomentNow(moment: MemoryItemMoment, today: string): boolean {
	if (moment.every !== "year") {
		return isCheckInDay(moment, today);
	}
	const at = new Date(utcOf(today));
	return at.getUTCMonth() + 1 === moment.on && at.getUTCDate() <= SEASON_DAYS;
}

/**
 * The local hour a moment checks in at: its part of the day's, kept inside
 * the hours their notification settings let them be reached, so an evening
 * is never put off to the next morning by the outreach layer's quiet window.
 * The layer still holds anything outside it; this only picks the time.
 */
export function momentHour(
	moment: MemoryItemMoment,
	notifications:
		| { quietWindow?: { dontReachBefore: number; dontReachAfter: number } }
		| undefined
): number {
	const hour = moment.part ? PART_HOUR[moment.part] : CHECK_IN_HOUR;
	const reach = notifications?.quietWindow;
	if (!reach) {
		return hour;
	}
	return Math.min(Math.max(hour, reach.dontReachBefore), reach.dontReachAfter);
}

/** When a moment comes round, in words: "Sunday evenings". */
export function momentInWords(moment: MemoryItemMoment): string {
	if (moment.every === "week") {
		const day = WEEKDAYS[moment.on] ?? "That day";
		return moment.part ? `${day} ${moment.part}s` : `${day}s`;
	}
	return moment.every === "month"
		? "This time of the month"
		: "This time of year";
}

/** The part of today a moment asks about. */
const NOW_WORDS: Record<MemoryItemDayPart, string> = {
	afternoon: "today",
	evening: "tonight",
	morning: "this morning",
	night: "tonight",
};

/**
 * What an anticipated moment's check-in says on the lock screen and in
 * Telegram: when it is, never what weighs then; that it has come up, never
 * that Xolace expected it; and a question. The mirror and Talk know what
 * they said about it and what helped (memory/gate.ts).
 */
export function momentEventCheckInContent(moment: MemoryItemMoment): {
	body: string;
} {
	const when = momentInWords(moment);
	const verb = moment.every === "week" ? "have" : "has";
	const now = moment.part ? NOW_WORDS[moment.part] : "today";
	return {
		body: `${when} ${verb} come up a few times. How’s ${now} sitting with you? I’m here if you want to talk.`,
	};
}
