import type { IconName } from "@/components/shared/icon";

/** The Widget page in Settings: what the widget is, and how to add it. */
export const WIDGET_SETUP_COPY = {
	add: {
		button: "Add to home screen",
		cantOpen: "Couldn't open that here. The steps below still work.",
		note: "Your phone asks before adding it. Once it's there, you can resize it.",
	},
	intro: {
		body: "When something's waiting for you, like a check-in or a letter, it tells you first. Otherwise it shows how you've been showing up, like your streak. One tap on its quick action takes you straight in.",
		title: "Xolace, one glance away",
	},
	pinned:
		"Want it to show the same thing every time? Touch and hold your widget, tap Edit Widget, and pin your streak, your sparks or today's quote, with the quick action you like.",
	placed: {
		another: {
			android: "Add another anytime.",
			ios: "Follow the steps again to add another size.",
		},
		title: "Your widget is on your screen",
	},
	preview: {
		a11y: "Preview of the Xolace widget: Your streak, Day 6. You showed up today. Quick action: Vent.",
		action: "Vent",
		detail: "You showed up today.",
		eyebrow: "Your streak",
		headline: "Day 6",
	},
	/** The row on Settings' home. */
	row: {
		label: "Widget",
		placed: "On your screen",
	},
	steps: {
		android: {
			byHand: "Or add it yourself",
			home: [
				"Touch and hold an empty spot on your home screen",
				"Tap Widgets",
				"Find Xolace",
				"Touch and hold it, then drag it into place",
			],
			title: "On your home screen",
		},
		ios: {
			home: [
				"Touch and hold an empty spot on your home screen",
				"Tap Edit, then Add Widget",
				"Search for Xolace",
				"Pick a size and tap Add Widget",
			],
			homeTitle: "On your home screen",
			lock: [
				"Touch and hold your lock screen",
				"Tap Customize, then Lock Screen",
				"Tap the space under the time",
				"Choose Xolace",
			],
			lockTitle: "On your lock screen",
		},
		step: (n: number, text: string) => `Step ${n}. ${text}`,
	},
	title: "Widget",
	unsupported: {
		sub: "Once your iPhone is updated, you can add it here.",
		title: "The widget needs iOS 17 or later",
	},
} as const;

export const WIDGET_SETUP_ICONS = {
	action: { android: "air", ios: "wind" },
	eyebrow: { android: "local_fire_department", ios: "flame.fill" },
	placed: { android: "check_circle", ios: "checkmark.circle.fill" },
	unsupported: { android: "info", ios: "info.circle" },
} as const satisfies Record<string, IconName>;
