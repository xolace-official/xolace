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

export const ANTICIPATED_SIGHTINGS = 3;

const SEEN_ROUNDS_KEPT = 12;

// Between two check-ins on one moment (#1249: was 14).
export const MOMENT_GAP_DAYS = 7;

export const USER_MOMENT_GAP_DAYS = 7;

const DAYS_SEARCHED = 366;

const FRESH_DAYS: Record<MemoryItemMoment["every"], number> = {
	month: 100,
	week: 42,
	year: 400,
};

const SEASON_DAYS = 7;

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

export const awaitsSightings = (
	item: Pick<Doc<"memory_items">, "sightings"> & { type: MemoryItemType }
) =>
	item.type === "anticipated_moment" && item.sightings < ANTICIPATED_SIGHTINGS;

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

function nextDay(moment: MemoryItemMoment, from: string): string {
	for (let i = 0; i <= DAYS_SEARCHED; i++) {
		const date = plusDays(from, i);
		if (isCheckInDay(moment, date)) {
			return date;
		}
	}
	throw new Error(`No day for moment ${JSON.stringify(moment)}`);
}

export function momentFresh(
	moment: MemoryItemMoment,
	seenOn: string[] | undefined,
	date: string
): boolean {
	const last = (seenOn ?? []).filter(isEventDate).sort().at(-1);
	return last !== undefined && daysFrom(last, date) <= FRESH_DAYS[moment.every];
}

export function momentEventCheckInDate(
	planned: {
		moment: MemoryItemMoment;
		seenOn?: string[];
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

export function isMomentNow(moment: MemoryItemMoment, today: string): boolean {
	if (moment.every !== "year") {
		return isCheckInDay(moment, today);
	}
	const at = new Date(utcOf(today));
	return at.getUTCMonth() + 1 === moment.on && at.getUTCDate() <= SEASON_DAYS;
}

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

export function momentInWords(moment: MemoryItemMoment): string {
	if (moment.every === "week") {
		const day = WEEKDAYS[moment.on] ?? "That day";
		return moment.part ? `${day} ${moment.part}s` : `${day}s`;
	}
	return moment.every === "month"
		? "This time of the month"
		: "This time of year";
}

const NOW_WORDS: Record<MemoryItemDayPart, string> = {
	afternoon: "today",
	evening: "tonight",
	morning: "this morning",
	night: "tonight",
};

/** A moment check-in's question: its push's line, and its card's (#1249). */
export function momentQuestion(moment: MemoryItemMoment): string {
	const when = momentInWords(moment);
	const verb = moment.every === "week" ? "have" : "has";
	const now = moment.part ? NOW_WORDS[moment.part] : "today";
	return `${when} ${verb} come up a few times. How’s ${now} sitting with you?`;
}

/**
 * A moment check-in's first line on Telegram: it names nothing, since the
 * chat shows the moment's question only once revealed, under this line.
 */
export const MOMENT_TELEGRAM_CONTENT = {
	body: "Just checking in. I’m thinking of you, and I’m here if you want to talk.",
} as const;

export function momentEventCheckInContent(moment: MemoryItemMoment): {
	body: string;
} {
	return {
		body: `${momentQuestion(moment)} I’m here if you want to talk.`,
	};
}
