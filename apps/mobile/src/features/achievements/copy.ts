export const COPY = {
	arrival: {
		close: "Close",
		counting: (shown: number, sparks: number) =>
			`+${shown} ${sparks === 1 ? "spark" : "sparks"}`,
		dotsLabel: (step: number, total: number) => `Badge ${step + 1} of ${total}`,
		engravedDay: "Today",
		eyebrow: (count: number) =>
			count > 1 ? `${count} NEW BADGES` : "NEW BADGE",
		heading: (title: string, copy: string, sparks: number) =>
			`New badge. ${title}. ${copy} Plus ${sparks} ${sparks === 1 ? "spark" : "sparks"}.`,
		hint: "Drag it to turn it over. Tap it for more confetti.",
		lovely: "Lovely",
		next: "Next",
	},
	backfill: {
		cta: "See them",
		eyebrowFirst: "BADGES ARE HERE",
		eyebrowSince: "SINCE YOU WERE LAST HERE",
		line: "Everything you did before badges arrived counts.",
		title: (first: boolean, badges: number, sparks: number) =>
			`${first ? "You've already earned" : "You earned"} ${plural(badges, "badge")} and ${plural(sparks, "spark")}`,
	},
	badge: {
		addWidget: "Add a widget",
		addWidgetHint: "Shows how to put Xolace on your screen",
		back: "Back",
		engrave: "XOLACE",
		gone: "This badge isn't here anymore.",
		hint: {
			drag: "Drag to turn it over · Swipe down to put it back",
			locked: "Swipe down to put it back",
			tap: "Tap it to turn it over · Swipe down to put it back",
		},
		image: (title: string, earned: boolean) =>
			`${earned ? title : `${title}, locked`}, badge`,
		landed: (title: string, copy: string, date: string, sparks: number) =>
			`${title}, heading. ${copy} Unlocked on ${date}. Plus ${sparks} sparks.`,
		pin: "Pin",
		pinHint: "Shows it on your profile",
		pinned: "Pinned",
		putBack: "Put back",
		share: "Share",
		shareMessage: (title: string, date: string) =>
			`${title} · Unlocked on ${date} · Xolace`,
		turnOver: "Turn over",
		unlockedOn: (date: string) => `Unlocked on ${date}`,
		unpinHint: "Takes it off your profile",
	},
	card: {
		after: " achievement",
		before: "I unlocked the ",
		byline: (name: string) => `— ${name}`,
		cantMake: "Couldn't make the card. Try again.",
		image: (title: string, date: string, name: string | null) =>
			`Share card: I unlocked the ${title} achievement. Unlocked on ${date}.${name ? ` ${name}.` : ""} Xolace, xolaceinc.com`,
		includeName: "Include my name",
		includeNameHint: (name: string) => `Adds “${name}” to the card`,
		loading: "Loading the card",
		noShare: "Sharing isn't available on this phone.",
		share: "Share",
		site: "xolaceinc.com",
		title: "Share this badge",
		unlockedOn: (date: string) => `Unlocked on ${date}`,
	},
	freeze: {
		buy: (price: number) => `Buy a freeze · ${price}`,
		holds: (freezes: number, cap: number) =>
			`Covers one missed day · you hold ${freezes} of ${cap}`,
		title: "Buy a streak freeze",
	},
	list: {
		latest: (title: string) => `Latest: ${title}`,
		latestLabel: (title: string) => `Latest: ${title}. Opens the badge`,
		loading: "Loading achievements",
		nextUp: (title: string) => `Next up: ${title}`,
		openHint: "Opens the badge",
		sparksEarned: "SPARKS EARNED",
		spend: (balance: number, badges: number) =>
			`${balance} to spend · ${plural(badges, "badge")}`,
		title: "Achievements",
		unlocked: (earned: number, total: number) =>
			`${earned} of ${total} unlocked`,
	},
	milestone: {
		daysInARow: "days in a row",
		// What the day put in hand (B14). Nothing added: no card.
		freeze: {
			line: "It keeps your streak lit on a day you miss. You can hold two.",
			title: "You earned a freeze",
		},
		inARow: (days: number) => `${days} in a row`,
		label: (day: number, line: string, added: string | null) =>
			`${day} days in a row. ${line}${added ? ` ${added}.` : ""}`,
		lastSeven: "The last 7 days",
		saver: {
			line: "It can rekindle your streak if it goes quiet. You can hold one.",
			title: "You earned a streak saver",
		},
	},
	pins: {
		limit: "You can pin 3 badges. Unpin one to pin this.",
		pinFailed: "Couldn't pin this badge. Try again.",
		unpinFailed: "Couldn't unpin this badge. Try again.",
	},
	sparks: (sparks: number, earned: boolean) =>
		`${earned ? "+" : ""}${sparks} ${sparks === 1 ? "spark" : "sparks"}`,
} as const;

function plural(count: number, noun: string) {
	return `${count} ${noun}${count === 1 ? "" : "s"}`;
}
