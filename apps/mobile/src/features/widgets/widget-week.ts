import { widgetLink } from "@/lib/widgets/payload";
import type { WidgetWeek, WidgetWeekDay } from "@/lib/widgets/week-payload";
import { WIDGET_COPY as C } from "./copy";
import type { WidgetSnapshot } from "./widget-headline";

/**
 * The large "your week" widget (#957): the last 7 local days for Plus, the
 * locked state for everyone else. The days come from the server in the
 * user's timezone; this only names them and moves them on at midnight.
 */

type Week = WidgetSnapshot["week"];

const W = C.week;

/**
 * The Plus screen, opened from the widget. `surface=widget` tells the paywall
 * (and its events) where the open came from, as `from=widget` does the app.
 */
const PLUS_SCREEN = widgetLink("upgrade", { surface: "widget" });

/** What the large widget draws beside the headline: the days, or the lock. */
export function weekView(snapshot: WidgetSnapshot): WidgetWeek {
	if (!snapshot.plus) {
		return {
			actionLabel: W.locked.action,
			days: [],
			spoken: W.locked.summary,
			state: "locked",
			summary: W.locked.summary,
			title: W.title,
			url: PLUS_SCREEN,
		};
	}
	const { week } = snapshot;
	const days: WidgetWeekDay[] = week.map((day, i) => ({
		label: W.initials[weekday(day.dayKey)],
		showedUp: day.showedUp,
		today: i === week.length - 1,
	}));
	return {
		actionLabel: "",
		days,
		spoken: spokenWeek(week),
		state: "open",
		summary: summaryOf(week),
		title: W.title,
		url: "",
	};
}

/**
 * The week a local midnight later: the oldest day drops off, and a new today
 * starts, not yet showed up. The next snapshot says the rest.
 */
export function weekAfterMidnight(week: Week): Week {
	const today = week.at(-1);
	if (!today) {
		return week;
	}
	return [
		...week.slice(1),
		{ dayKey: shiftDay(today.dayKey, 1), showedUp: false },
	];
}

function summaryOf(week: Week): string {
	const count = week.filter((day) => day.showedUp).length;
	if (count === 0) {
		return W.none;
	}
	return count === week.length ? W.every : W.some(count);
}

function spokenWeek(week: Week): string {
	const shown = week.filter((day) => day.showedUp);
	if (shown.length === 0) {
		return `${W.none}.`;
	}
	if (shown.length === week.length) {
		return W.spokenEvery;
	}
	const today = week.at(-1);
	const names = shown.map((day) =>
		day === today ? W.today : W.names[weekday(day.dayKey)]
	);
	return W.spoken(shown.length, listOf(names));
}

/** "a", "a and b", "a, b and c". */
function listOf(words: readonly string[]): string {
	if (words.length < 2) {
		return words.join("");
	}
	return `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
}

/** A "YYYY-MM-DD" day's weekday, Sunday 0. A calendar day, so no timezone. */
const weekday = (dayKey: string) => dayDate(dayKey).getUTCDay();

function shiftDay(dayKey: string, days: number): string {
	const date = dayDate(dayKey);
	date.setUTCDate(date.getUTCDate() + days);
	return date.toISOString().slice(0, 10);
}

const dayDate = (dayKey: string) => new Date(`${dayKey}T00:00:00Z`);
