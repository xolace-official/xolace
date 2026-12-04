const count = (n: number) => n.toLocaleString("en-US");

/** Every string on "Your pieces" and the composer (#997), in the root glossary's words. */
export const PIECES_COPY = {
	busy: "One piece at a time. This one's on its way.",
	/** Words that read as a crisis (#999, #983): the care sheet, as letters have it. */
	care: {
		body: "These words sound like you're carrying something really heavy. Before we make anything, can we make sure you're okay?",
		breathe: "Breathe with me first",
		notNow: "Not right now",
		show: "Show me who I can talk to",
		talk: "Talk to a Xolacer",
		title: "I hear you.",
	},
	/** Thirty words checks a local day (#1002), refused or not. */
	checksSpent: "That's enough tries for today. You can try again tomorrow.",
	composerTitle: "Make",
	descriptionPlaceholder: "What do you want to hear?",
	/** A failed card (#998). */
	dismiss: "Dismiss",
	/** A refused card's Edit mine (#999): the maker's own words back. */
	editMine: "Edit mine",
	failed: "That one didn't come through",
	getCredits: "Get credits",
	instrumental: "Instrumental",
	length: {
		30: "30 sec",
		60: "1 min",
		120: "2 min",
		180: "3 min",
	},
	lengthOption: (label: string, price: number) =>
		`${label} · ${count(price)} credits`,
	/** Ten pieces a local day (#1002); failed and refused ones don't count. */
	limit: "That's all for today. You can make more pieces tomorrow.",
	/** Who the lock screen says a piece is by. */
	lockScreenArtist: "Xolace",
	make: "Make a piece",
	makeIt: "Make it",
	/** ElevenLabs turned away names or lines from a song (#999, #983). */
	names:
		"Our music partner can't use the names of artists, songs or labels, or lines from existing songs.",
	namesSuggestion:
		"Our music partner can't use the names of artists, songs or labels, or lines from existing songs. Here's a version that should work:",
	none: "Nothing made yet. Describe something you'd like to hear and Xolace makes it for you.",
	onlyYou: "Only you hear these",
	orShorter: (label: string, price: number) =>
		`or make a ${label} piece (${count(price)})`,
	pause: "Pause",
	/** Staff paused Make, by the switch or the monthly ceiling (#1003): nothing is held. */
	paused: "Making pieces is paused for now. Your credits are untouched.",
	play: "Play",
	/** Fetching the play link failed: the play button tries again (#1014 review). */
	playFailed: "Couldn't play",
	playRetry: "Try playing again",
	price: (price: number, total: number) =>
		`${count(price)} credits · you have ${count(total)}`,
	priceChanged: (price: number) =>
		`The price is now ${count(price)} credits. Tap again to make it.`,
	/** Words Xolace won't make a piece from (#999). No strikes, nothing kept. */
	refused:
		"I can't make a piece from these words. Change anything you like and try again. Nothing was charged.",
	released: (credits: number) => `Your ${count(credits)} credits are back`,
	replace: {
		keep: "Keep mine",
		replace: "Replace",
		title: "Replace what you're writing?",
	},
	short: (missing: number) => `You need ${count(missing)} more credits`,
	status: {
		making: "Being made · about a minute",
		waiting: "Waiting to start",
	},
	title: "Your pieces",
	tryAgain: "That didn't go through. Try again.",
	/** The words couldn't be checked: fails closed (#999). */
	unavailable:
		"I couldn't get that ready just now. Nothing was charged. Try again in a moment.",
	/** A refused card's suggestion into the composer (#999). */
	useThis: "Use this",
	useWords: "Use these words",
} as const;
