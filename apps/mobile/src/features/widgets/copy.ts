/** Every string the widget model writes into a widget headline or action. */
export const WIDGET_COPY = {
	daysShowedUp: (days: number) =>
		days === 1 ? "1 day showed up" : `${days} days showed up`,
	daysShowedUpShort: (days: number) => (days === 1 ? "1 day" : `${days} days`),
	detail: {
		open: "Today's still open.",
		showedUp: "You showed up today.",
	},
	firstDay: {
		headline: "Your first day starts here",
		short: "Start here",
	},
	streak: (day: number) => `Day ${day}`,
	vent: "Vent",
} as const;
