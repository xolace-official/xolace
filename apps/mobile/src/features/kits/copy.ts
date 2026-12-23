/** Every string on a support kit's page. Card and maker words: `@/components/support-kit/copy`. */
export const KIT_PAGE = {
	add: {
		added: "Added to your kits",
		already: "Already in your kits",
		button: "Add",
		failed: "Couldn't add the kit. Try again.",
		inYourKits: "In your kits",
		/** Before adding a kit shared by link, or an item of one, every time (#1240). */
		unchecked: {
			body: "Xolace hasn't checked this kit. It was shared by link, not put on the shelf. Look through it before you add it.",
			confirm: "Add anyway",
			notNow: "Not now",
			title: "This kit hasn't been checked",
		},
		view: "View",
	},
	/** No reason: switched off, delisted, taken down and unknown all read the same. */
	closed: "This kit isn't available anymore",
	crisis: "Not safe right now? Get help now",
	disclaimer: "Tips from people, not medical advice or treatment.",
	item: {
		/** Its maker took it out, and they keep it (#1243). */
		dropped: "No longer in the kit. It's yours to keep.",
		/** Putting it in their own words, and going back to the maker's (#1243). */
		edit: "Edit",
		edited: "In your own words",
		howToTell: "How you can tell it worked",
		makers: {
			body: "Your words for this item go.",
			button: "Use the maker's version",
			cancel: "Keep mine",
			confirm: "Use the maker's",
			taking: "Changing it back…",
			title: "Use the maker's version?",
		},
		/** The item's button, by what it opens. */
		open: {
			exercise: "Start the exercise",
			piece: "Play the piece",
			read: "Read it",
			reflection: "Reflect",
			track: "Play the track",
			vent: "Vent",
			xolacer: "Find a Xolacer",
		},
		/** A plain item's actions on their copy (#1235). */
		plain: {
			call: "Call",
			change: "Change",
			changeMinutes: "Change minutes",
			choose: "Choose someone",
			didIt: "I did it",
			didItDone: "Nice one.",
			failed: "Couldn't save that. Try again.",
			fewer: "Fewer minutes",
			message: "Message",
			minutes: (m: number) => `${m} min`,
			more: "More minutes",
			noNumber: "Couldn't open that. Try choosing them again.",
			saveMinutes: "Save",
			startTimer: (m: number) => `Start the timer · ${m} min`,
			unfilled: "No one chosen yet.",
		},
		/** Taking one item off their copy, and adding it back (#1236). */
		remove: {
			addBack: "Add it back",
			addedBack: "Added back",
			addingBack: "Adding it back…",
			body: "It stops being one of your tools. Anything you changed in it goes too.",
			/** The maker's item may stand for a tool they had before the kit. */
			bodyMade:
				"It leaves this kit. If it was already one of your tools, it stays yours.",
			button: "Remove from my kit",
			cancel: "Cancel",
			confirm: "Remove",
			failed: "Couldn't change your kit. Try again.",
			gone: "This item isn't in the kit anymore.",
			removed: "You removed this",
			removing: "Removing…",
			title: "Remove this item?",
		},
		steps: "Steps",
		/** Content that's gone: the item stays, as a plain one. */
		unavailable: "No longer in Xolace",
		whenToUse: "When to use it",
	},
	loading: "Loading the kit",
	madeBy: "Made by",
	/** The ⋯ menu on their copy, and taking the whole kit off (#1236). */
	menu: {
		edit: "Edit",
		makeYourOwn: "Make your own from this",
		more: "More",
		remove: "Remove from my kits",
		removing: "Removing from your kits…",
	},
	remove: {
		body: "Its items stop being your tools. Anything you changed in them goes too.",
		/** A kit they made and never shared goes with their copy. */
		bodyMade:
			"You made this kit and no one else has it, so it's gone for good. Tools you already had stay yours.",
		/** One they ever shared stays theirs, and with whoever added it (#1240). */
		bodyMadeShared:
			"It stays in Kits you made, and anyone who added it keeps theirs. Tools you already had stay yours.",
		/** A change asked for while another still runs: never dropped silently. */
		busy: "Still changing your kit. Try again in a moment.",
		cancel: "Cancel",
		confirm: "Remove",
		done: "Removed from your kits",
		failed: "Couldn't remove the kit. Try again.",
		title: "Remove this kit?",
	},
	report: { ask: "Something wrong with this kit?", link: "Let us know" },
	whatYouGet: {
		line: "Each one becomes yours to change. Use what helps, skip the rest.",
		title: "What you'll get",
	},
	yours: "You made this kit",
} as const;

/** Pasting a kit's link after a sign-in, for a new iPhone install (#1242). */
export const KIT_PASTE = {
	// iOS turns down a paste of something copied a while ago, and tells the app
	// nothing, so the line says what to do when the button stays quiet.
	line: "Paste it here. If nothing happens, tap the link again.",
	notALink: "That isn't a kit link. Copy the link again, then tap Paste.",
	notNow: "Not now",
	title: "Got a kit link?",
} as const;

/** Every string on "Your kits". */
export const YOUR_KITS = {
	closed: "Kits aren't available right now",
	empty: "Kits you add show up here.",
	find: "Find a kit",
	installed: "Installed",
	loading: "Loading your kits",
	made: "Kits you made",
	/** The permanent way into making one (#1239), once the offer has gone. */
	make: "Make a kit",
	/** A quiet note on kits of theirs others remixed: never who (#1239). */
	remixed: (kit: string, times: number) =>
		times === 1
			? `Someone made their own kit from ${kit}.`
			: `${times} more kits were made from ${kit}.`,
	/** The team decided on a kit of theirs (#1244); why follows. */
	reviewed: {
		approved: (kit: string) => `${kit} is on the shelf.`,
		changes_asked: (kit: string) => `We asked for a change to ${kit}.`,
		rejected: (kit: string) => `${kit} isn't going on the shelf.`,
	},
	/** Where a made kit stands, by the server's `state`; one it doesn't know shows none. */
	state: {
		changes_asked: "Changes asked for",
		delisted: "Off the shelf",
		draft: "Draft",
		in_review: "In review",
		link_only: "Shared by link",
		listed: "On the shelf",
		rejected: "Not on the shelf",
		taken_back: "Taken back",
		taken_down: "Taken down",
		withdrawn: "Not shared anymore",
	},
	title: "Your kits",
} as const;

/** The kit timer screen (#1235). */
export const KIT_TIMER = {
	close: "Stop the timer",
	done: "Time's up",
	doneLine: "That counts. Come back to it whenever it helps.",
	finish: "Done",
	left: "left",
	// The notice's title when the item's name may not reach the lock screen
	// (the server's `sayable`, #1250); the body never names the item or kit.
	notification: "Your timer's done",
	notificationBody: "Your kit timer is done.",
} as const;

/** The sheet that fills a reach out slot (#1235). */
export const REACH_OUT = {
	contact: "Choose from your contacts",
	contactLine: "They stay on this phone. Xolace never gets their number.",
	failed: "Couldn't save that. Try again.",
	noNumber: "That contact has no phone number.",
	people: "Your people",
	peopleOff: "Personal memory is off, so only your contacts are here.",
	title: (slot: string) => slot,
} as const;
