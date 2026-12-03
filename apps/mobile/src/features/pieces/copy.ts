const count = (n: number) => n.toLocaleString("en-US");

/** Every string on "Your pieces" and the composer (#997), in the root glossary's words. */
export const PIECES_COPY = {
	busy: "One piece at a time. This one's on its way.",
	composerTitle: "Make",
	descriptionPlaceholder: "What do you want to hear?",
	/** A failed card (#998). */
	dismiss: "Dismiss",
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
	/** Who the lock screen says a piece is by. */
	lockScreenArtist: "Xolace",
	make: "Make a piece",
	makeIt: "Make it",
	none: "Nothing made yet. Describe something you'd like to hear and Xolace makes it for you.",
	onlyYou: "Only you hear these",
	orShorter: (label: string, price: number) =>
		` · or make a ${label} piece (${count(price)})`,
	pause: "Pause",
	play: "Play",
	price: (price: number, total: number) =>
		`${count(price)} credits · you have ${count(total)}`,
	priceChanged: (price: number) =>
		`The price is now ${count(price)} credits. Tap again to make it.`,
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
	useWords: "Use these words",
} as const;
