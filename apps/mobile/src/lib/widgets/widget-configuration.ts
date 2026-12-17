/**
 * The settings a user edits on a placed Xolace widget (iOS 17+, #956), as
 * `expo-widgets` turns them into a WidgetKit AppIntent. Each placed widget
 * keeps its own values, and the layout reads them from
 * `environment.configuration`.
 *
 * Permanent once shipped: placed widgets store the parameter names and the
 * enum values below. Never rename or remove one; only append. The titles and
 * labels are what the edit sheet shows and may change. Values must be Swift
 * identifiers. Arrays, not objects, because their order is the edit sheet's
 * (the formatter sorts object keys). `app.config.ts` imports this file, so it
 * imports nothing.
 */

/** What a widget shows: Xolace's headline (the default), or one thing it's pinned to. */
const SHOW = [
	{ name: "Xolace chooses", value: "xolace" },
	{ name: "Streak", value: "streak" },
	{ name: "Days showed up", value: "daysShowedUp" },
	{ name: "Sparks and latest badge", value: "sparks" },
	{ name: "Today's quote", value: "quote" },
] as const;

/** A pinned widget's quick action (Vent, the default); unpinned ones ignore it. */
const QUICK_ACTION = [
	{ name: "Vent", value: "vent" },
	{ name: "Talk", value: "talk" },
	{ name: "Sit", value: "sit" },
	{ name: "Check in", value: "checkIn" },
] as const;

export type WidgetShow = (typeof SHOW)[number]["value"];
/** Every `show` but Xolace's own choice. */
export type PinnedShow = Exclude<WidgetShow, "xolace">;
export type WidgetQuickAction = (typeof QUICK_ACTION)[number]["value"];

export const PINNED_SHOWS = SHOW.map((option) => option.value).filter(
	(value): value is PinnedShow => value !== "xolace"
);
export const WIDGET_QUICK_ACTIONS = QUICK_ACTION.map((option) => option.value);

/**
 * The quick-action widget's one setting: which action it opens. Talk leads
 * (its default); the values are the pinned quick action's, so both widgets
 * name an action the same way.
 */
const ACTION = [
	{ name: "Talk", value: "talk" },
	{ name: "Vent", value: "vent" },
	{ name: "Sit", value: "sit" },
	{ name: "Check in", value: "checkIn" },
] as const satisfies readonly { name: string; value: WidgetQuickAction }[];

/** What the layout reads from `environment.configuration`. */
export interface XolaceWidgetConfiguration {
	quickAction: WidgetQuickAction;
	show: WidgetShow;
}

/** The `ios.configuration` block `app.config.ts` gives `expo-widgets`. */
export const XOLACE_WIDGET_CONFIGURATION = {
	description: "Choose what this widget shows, and its quick action.",
	// Built in edit-sheet order: Show first.
	parameters: Object.fromEntries([
		["show", { default: "xolace", title: "Show", type: "enum", values: SHOW }],
		[
			"quickAction",
			{
				default: "vent",
				title: "Quick action (when pinned)",
				type: "enum",
				values: QUICK_ACTION,
			},
		],
	]),
	title: "Xolace",
};

/** What the quick-action widget's layout reads from `environment.configuration`. */
export interface QuickActionWidgetConfiguration {
	action: WidgetQuickAction;
}

/** The quick-action widget's `ios.configuration` for `expo-widgets`. */
export const QUICK_ACTION_WIDGET_CONFIGURATION = {
	description: "Choose what one tap opens.",
	parameters: {
		action: { default: "talk", title: "Action", type: "enum", values: ACTION },
	},
	title: "Quick action",
};
