import { QUICK_ACTION_WORDS } from "@/lib/widgets/quick-action-payload";

/** Every string the widget model writes into a widget headline or action. */
export const WIDGET_COPY = {
	achievement: {
		action: "See it",
		detail: "A new badge is yours.",
		/** The lock screen's rectangle: a badge title can run past its two lines. */
		lock: "A new badge is yours",
		short: "New badge",
	},
	daysShowedUp: (days: number) =>
		days === 1 ? "1 day showed up" : `${days} days showed up`,
	daysShowedUpShort: (days: number) => (days === 1 ? "1 day" : `${days} days`),
	detail: {
		showedUp: "You showed up today.",
	},
	/**
	 * The small label over each headline (the frosted widget's eyebrow): what
	 * kind of thing the headline is, never anything from it.
	 */
	eyebrow: {
		achievement: "New badge",
		daysShowedUp: "Showing up",
		followUp: "Check-in",
		letter: "Letter",
		name: "Xolace",
		sparks: "Sparks",
		streak: "Your streak",
		streakAtRisk: "Today",
	},
	firstDay: {
		headline: "Your first day starts here",
		short: "Start here",
	},
	followUp: {
		action: "Check in",
		detail: "Whenever you're ready.",
		/** Presence only: the words every public surface may show (ADR 0005). */
		waiting: "A check-in is waiting",
	},
	/** Only that a letter came, never its words. */
	letter: {
		action: "Read it",
		detail: "Read it whenever you like.",
		headline: "A letter came for you",
		short: "A letter for you",
	},
	/** The lock screen (#955): beside the date, a showing-up fact and the name. */
	lock: {
		/** Over the circle's number: the streak's day, or days showed up. */
		day: "Day",
		days: (days: number) => (days === 1 ? "Day" : "Days"),
		inline: (fact: string) => `${fact} · Xolace`,
		name: "Xolace",
	},
	/** A pinned widget (#956): what it shows, and its quick actions. */
	pinned: {
		/** The same words as the quick-action widget's. */
		actions: {
			checkIn: QUICK_ACTION_WORDS.checkIn.label,
			sit: QUICK_ACTION_WORDS.sit.label,
			talk: QUICK_ACTION_WORDS.talk.label,
			vent: QUICK_ACTION_WORDS.vent.label,
		},
		quote: {
			curated: "Today's quote",
			/** Before today's quote is picked. */
			none: "Today's quote is on its way",
			noneShort: "Quote on its way",
			personal: "Your quote for today",
		},
		sparks: {
			count: (sparks: number) =>
				sparks === 1 ? "1 spark" : `${sparks} sparks`,
			label: "Sparks",
			latest: (title: string) => `Latest: ${title}`,
		},
		/** Pinned to the streak with none going: a start, never a 0 or a loss. */
		streakStart: {
			headline: "A new streak starts today",
			short: "New streak",
		},
	},
	streak: (day: number) => `Day ${day}`,
	/** From 18:00, a streak today hasn't kept yet. Gentle: no countdown, no loss. */
	streakAtRisk: {
		action: "Sit for a minute",
		detail: (day: number) => `A ${day}-day streak so far.`,
		headline: "Still time to show up today",
		short: "Still time today",
	},
	vent: "Vent",
	/**
	 * The large "your week" widget (#957). A missed day is never a loss: the
	 * line counts the days showed up, or says the week starts here.
	 */
	week: {
		every: "Every day this week",
		/** Weekday initials, Sunday first (`Date.getUTCDay`). */
		initials: ["S", "M", "T", "W", "T", "F", "S"],
		locked: {
			action: "See Xolace+",
			summary:
				"See the days you showed up this week, at a glance. Part of Xolace+.",
		},
		/** Weekday names, Sunday first, for the spoken week. */
		names: [
			"Sunday",
			"Monday",
			"Tuesday",
			"Wednesday",
			"Thursday",
			"Friday",
			"Saturday",
		],
		none: "Your week starts here",
		some: (days: number) => `${days} of the last 7 days`,
		spoken: (days: number, list: string) =>
			`You showed up ${days} of the last 7 days: ${list}.`,
		spokenEvery: "You showed up every day this week.",
		title: "Your week",
		today: "today",
	},
} as const;
