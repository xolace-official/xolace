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
	/** Delete on a ready piece (#1007), asked once: nothing comes back. */
	delete: {
		body: "You won't get the credits back.",
		cancel: "Cancel",
		confirm: "Delete",
		title: "Delete this piece?",
	},
	descriptionPlaceholder: "What do you want to hear?",
	/** A failed card (#998). */
	dismiss: "Dismiss",
	/** Draft for me (#1000): free, never a generate. */
	draft: {
		chip: "Draft for me",
		drafting: "Drafting…",
		kept: "Couldn't draft that just now. Your words are as you left them.",
		refused:
			"I can't write lyrics for these words. Change anything you like and try again.",
		spent: "That's all the drafts for today. You can draft more tomorrow.",
	},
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
	/** The Lyrics chip and field (#1000). */
	lyrics: {
		chip: "Lyrics",
		label: "Lyrics",
		placeholder: "Your lyrics, or tap Draft for me",
		/** Said once, by the field: where the words go. */
		privacy:
			"Your description and lyrics go to Xolace's music partner to make this piece.",
	},
	make: "Make a piece",
	makeIt: "Make it",
	/** A ready piece's ⋯ menu, on its card and in the player (#1007). */
	menu: {
		delete: "Delete",
		label: "More",
		makeAgain: "Make again",
		rename: "Rename",
	},
	/** ElevenLabs turned away names or lines from a song (#999, #983). */
	names:
		"Our music partner can't use the names of artists, songs or labels, or lines from existing songs.",
	namesSuggestion:
		"Our music partner can't use the names of artists, songs or labels, or lines from existing songs. Here's a version that should work:",
	/** A ready piece not yet played (#1005). */
	new: "New",
	none: "Nothing made yet. Describe something you'd like to hear and Xolace makes it for you.",
	/** A piece that settled while the maker was elsewhere in the app (#1005). */
	notice: {
		failed: "Your piece didn't come through",
		listen: "Opens it in Make",
		ready: "Your piece is ready · Listen",
		released: (credits: number) => `Your ${count(credits)} credits are back`,
	},
	/** Without a connection (#1009): nothing is held, charged or queued. */
	offline: {
		cantReach:
			"Can't reach Xolace right now. You can make this when it's back.",
		make: "You're offline. You can make this when you're back.",
		/** A piece waiting or being made: the making runs on Xolace, not the phone. */
		making:
			"You're offline. It's still being made, and you'll see it when you're back.",
		/** Rename, Delete and drafting wait for a connection. */
		needsConnection: "Needs a connection.",
		/** A playing piece ran out of what it had loaded. */
		paused: "Paused · you're offline",
		play: "You're offline. Your pieces play when you're back.",
	},
	onlyYou: "Only you hear these",
	openHint: "Opens it in the player",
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
	/** Rename (#1007): only the maker sees the title, so nothing checks it. */
	rename: {
		cancel: "Cancel",
		desc: "Only you see this title.",
		field: "Title",
		save: "Save",
		title: "Rename this piece",
		tooLong: (max: number) => `Up to ${max} characters.`,
	},
	replace: {
		keep: "Keep mine",
		replace: "Replace",
		title: "Replace what you're writing?",
	},
	/** The Sections chip (#1001). */
	sections: "Sections",
	/** With a plan and Lyrics on, the composer's lyrics field gives way (#1001). */
	sectionsNote: "Your lyrics are in the sections. Tap to change them.",
	/** The Sections sheet (#1001): drafting is free, ✓ keeps the plan, ✕ leaves it. */
	sectionsSheet: {
		addPart: "Add a section",
		clear: "Clear sections",
		close: "Close",
		draft: "Draft the sections · free",
		draftAgain: "Draft again · free",
		drafting: "Drafting the sections…",
		empty:
			"Xolace drafts the parts of your piece from your description. Change any of it. Drafting is free.",
		heavier: (name: string) => `Make ${name} longer`,
		instrumental:
			"Instrumental, so the parts carry no words. Turn on Lyrics to write lines for each one.",
		keep: "Use these sections",
		lighter: (name: string) => `Make ${name} shorter`,
		linesLabel: (name: string) => `Lines for ${name}`,
		linesPlaceholder: "Lines for this part, or none",
		lineTooLong: (name: string) =>
			`A line in ${name} is too long to sing. Split it in two.`,
		nameLabel: "Section name",
		needWords: "Say what you want to hear first.",
		privacy:
			"Your sections and lyrics go to Xolace's music partner to make this piece.",
		quoted: (description: string) => `“${description}”`,
		removePart: (name: string) => `Remove ${name}`,
		removeStyle: (style: string) => `Remove ${style}`,
		subtitle: (length: string, sung: boolean) =>
			`${length} · ${sung ? "with lyrics" : "instrumental"}`,
		tooManyLines: (name: string) =>
			`${name} has more lines than a part can sing. Move some to another part.`,
		tooMuch: "That's more lyrics than a piece can sing. Shorten some parts.",
		unnamed: "Section",
		whole: "The whole piece",
	},
	short: (missing: number) => `You need ${count(missing)} more credits`,
	/** A generate that reached Xolace over a minute after its tap (#1009). */
	stale:
		"That took too long to reach Xolace, so nothing was made or charged. Tap again to make it.",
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
	/** A ready piece that's sung (#1000). */
	withLyrics: "With lyrics",
} as const;
