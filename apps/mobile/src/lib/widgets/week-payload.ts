/** The large widget's week in the payload (#957). */

/**
 * The last 7 local days, for the large widget (#957). `state` says what it
 * draws: `open` (Plus) the days; `locked` (free) only that the week is part
 * of Xolace+, opening the Plus screen on any tap; `none` (signed out, or
 * before the app has run) nothing, so the large widget draws as the medium.
 *
 * Flat rather than a union per state: the layouts run as serialized
 * functions in the widget's own runtime, where every field being present
 * (empty when unused) is simpler than narrowing, and the allowlist test
 * can name every key.
 */
export interface WidgetWeek {
	/** The locked state's button and link (the Plus screen); "" otherwise. */
	actionLabel: string;
	/** Oldest first, today last; empty unless `open`. */
	days: WidgetWeekDay[];
	/** The days as a sentence, for VoiceOver and TalkBack. */
	spoken: string;
	state: "open" | "locked" | "none";
	/** One line under the days, or the locked state's explanation. */
	summary: string;
	/** "Your week". */
	title: string;
	url: string;
}

/** One day of the week: its initial, and whether the user showed up. */
export interface WidgetWeekDay {
	label: string;
	showedUp: boolean;
	today: boolean;
}

export const WIDGET_WEEK_KEYS = [
	"state",
	"title",
	"summary",
	"spoken",
	"days",
	"actionLabel",
	"url",
] as const satisfies readonly (keyof WidgetWeek)[];

/** Signed out, or before the app has run: no week, and no Plus pitch either. */
export const NO_WEEK: WidgetWeek = {
	actionLabel: "",
	days: [],
	spoken: "",
	state: "none",
	summary: "",
	title: "",
	url: "",
};
