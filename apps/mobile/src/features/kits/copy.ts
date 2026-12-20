/** Every string on a support kit's page. Card and maker words: `@/components/support-kit/copy`. */
export const KIT_PAGE = {
	add: {
		added: "Added to your kits",
		already: "Already in your kits",
		button: "Add",
		failed: "Couldn't add the kit. Try again.",
		inYourKits: "In your kits",
		view: "View",
	},
	/** No reason: switched off, delisted, taken down and unknown all read the same. */
	closed: "This kit isn't available anymore",
	crisis: "Not safe right now? Get help now",
	disclaimer: "Tips from people, not medical advice or treatment.",
	item: {
		howToTell: "How you can tell it worked",
		/** The item's button, by what it opens. */
		open: {
			exercise: "Start the exercise",
			read: "Read it",
			reflection: "Reflect",
			track: "Play the track",
			vent: "Vent",
			xolacer: "Find a Xolacer",
		},
		steps: "Steps",
		/** Content that's gone: the item stays, as a plain one. */
		unavailable: "No longer in Xolace",
		whenToUse: "When to use it",
	},
	loading: "Loading the kit",
	madeBy: "Made by",
	report: { ask: "Something wrong with this kit?", link: "Let us know" },
	whatYouGet: {
		line: "Each one becomes yours to change. Use what helps, skip the rest.",
		title: "What you'll get",
	},
	yours: "You made this kit",
} as const;

/** Every string on "Your kits". */
export const YOUR_KITS = {
	closed: "Kits aren't available right now",
	empty: "Kits you add show up here.",
	find: "Find a kit",
	installed: "Installed",
	loading: "Loading your kits",
	title: "Your kits",
} as const;
