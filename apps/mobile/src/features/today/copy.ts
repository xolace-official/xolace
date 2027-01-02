import type { HeaderPart, TodayPhase } from "./today-model";

const COUNT_WORDS: Record<number, string> = { 3: "THREE", 4: "FOUR" };

export const COPY = {
	campfire: {
		campers: (n: number) => (n === 1 ? " camper" : " campers"),
		count: (emotion: string) => ` sat with ${emotion} by the fire this week.`,
		lighter: (percent: number) =>
			`When they say how they feel afterwards, ${percent}% say lighter.`,
		link: "You are not alone.",
		stats: (n: number) =>
			n === 1
				? " person has sat by this fire."
				: " people have sat by this fire.",
		warming: (emotion: string) =>
			`Others have sat with ${emotion} by this fire too.`,
	},
	card: {
		a11yHint: (doors: string, count: number) =>
			`Opens Reflect. ${doors} ${count === 1 ? "is" : "are"} in actions.`,
		and: "and",
		draft: "Your draft is still here",
		failed: {
			body: "Something got in the way. Open it to see what you can do.",
			hint: "Tap to open it",
			title: "That one didn't go through",
		},
		hint: (doors: string) => `Hold the card for ${doors}`,
		hintLead: "Hold the card for",
		monthLabel: "THIS MONTH",
		next: {
			body: "Your mirror landed. The next step is yours to choose.",
			hint: "Tap to pick up where you left off",
			title: "Where to from here?",
		},
		or: "or",
		placeholders: {
			day: [
				"Write it out…",
				"Start with one word…",
				"Or hold the mic and say it",
			],
			late: [
				"Say it, then set it down…",
				"One line is enough…",
				"Or hold the mic and say it",
			],
		},
		prompt: {
			dawn: "What are you waking up with?",
			day: "Ready to reflect?",
			evening: "Ready to reflect?",
			late: "What's carrying over?",
		} satisfies Record<TodayPhase, string>,
		ready: {
			body: "It's here for a little while, when you're ready.",
			hint: "Tap to open it",
			title: "Your mirror is ready",
		},
		speak: "Speak instead",
		waiting: {
			body: "Finding the words. It'll be here when you're back.",
			hint: "Tap to wait with it",
			title: "Still with your words",
		},
	},
	doors: {
		sit: { label: "Sit with this", sub: "Breathe first" },
		talk: { label: "Talk", sub: "Out loud" },
		title: "How do you want to let it out?",
		vent: { label: "Vent", sub: "Let it rip" },
		writeInstead: "Write instead",
	},
	finding: {
		back: "Back",
		notNow: "Not now",
		thanks: "Thank you. It helps us reach people like you.",
	},
	greeting: {
		afternoon: (name: string | null) =>
			name ? `Good afternoon, ${name}` : "Good afternoon",
		dawn: (name: string | null) =>
			name ? `Good morning, ${name}` : "Good morning",
		evening: (name: string | null) =>
			name ? `Good evening, ${name}` : "Good evening",
		late: (name: string | null) => (name ? `Still up, ${name}?` : "Still up?"),
		morning: (name: string | null) =>
			name ? `Good morning, ${name}` : "Good morning",
	} satisfies Record<HeaderPart, (name: string | null) => string>,
	help: "Get help now",
	kept: {
		answer: "Reflect on it",
		label: "The question you kept",
		letGo: "Let it go",
		reminder: "You asked for a reminder.",
		reminderOff: "Turn it off",
	},
	kindling: {
		a11y: {
			count: (k: number, n: number) => `${k} of ${n} tended`,
			later: "Later",
			next: "Next",
			passed: "Passed by",
			peekHint: "Shows this step below",
			tended: "Tended",
		},
		all: (n: number) => `ALL ${COUNT_WORDS[n] ?? n} TENDED`,
		allTitle: "The fire's kept. Flux saved it.",
		anyKind: { length: "WHEN YOU'RE READY", title: "A small step" },
		begin: "Begin",
		done: "DONE",
		doneEyebrow: "THIS KINDLING IS DONE",
		empty: {
			open: {
				action: "Talk",
				eyebrow: "NONE RIGHT NOW",
				hint: "Opens Talk",
				label: "Your kindling. None right now. Your next talk lights one.",
				title: "Your next talk lights one",
			},
			pitch: {
				action: "See how",
				eyebrow: "PART OF XOLACE+",
				hint: "Shows Xolace+",
				label: "Your kindling, part of Xolace+. A few steps, up to once a day.",
				title: "A few steps, up to once a day",
			},
			settingUp: {
				eyebrow: "SETTING UP",
				label: "Your kindling is being set up. It lands here when it’s ready.",
				title: "It lands here when it’s ready",
			},
		},
		info: "A few small steps of support, picked for what you brought: a breath, something to hear or read, something to try. A session that leaves something to sit with can light one. Tend them at your own pace.",
		infoLabel: "About your kindling",
		kinds: {
			audio: { length: "SOMETHING TO HEAR", title: "A voice for this" },
			breathing: { length: "A FEW MINUTES", title: "Sit with this" },
			bridge: { length: "WHEN YOU'RE READY", title: "Tell someone you trust" },
			music: { length: "SOMETHING TO HEAR", title: "Low sound for the quiet" },
			read: { length: "SOMETHING TO READ", title: "A few pages for this" },
			try: { length: "AWAY FROM THE APP", title: "Something to try" },
			xolacer: {
				length: "WHEN YOU WANT IT",
				title: "Someone who has been here",
			},
		},
		later: (length: string) => `LATER · ${length}`,
		next: (length: string) => `NEXT · ${length}`,
		of: (n: number) => ` of ${n} tended`,
		open: "Open your kindling",
		passed: "PASSED BY",
		// Up to one a day is the limit on Xolace+: never "after every talk", nor one right now.
		plusLine: {
			hint: "Shows Xolace+",
			text: "Up to one kindling a day with Xolace+",
		},
		seeIt: "See it",
		title: "Your kindling",
	},
	lateCare: {
		sub: "People you can reach, any time",
		title: "If tonight is heavy",
	},
	listen: {
		family: { music: "Music", support: "Support audio" },
		hint: "Opens the player",
		lateTitle: "For the quiet",
		locked: ", Xolace+",
		lockedHint: "Part of Xolace+",
		playing: ", playing",
		seeAll: "See all",
		seeAllLabel: "See all in Explore",
		title: "Something to listen to",
	},
	moments: {
		openHint: "Opens this moment",
		seeAll: "See all",
		seeAllLabel: "See all moments",
		title: "Your moments",
	},
	opensReflect: "Opens Reflect",
	partOfDay: {
		afternoon: "afternoon",
		dawn: "early",
		evening: "evening",
		late: "late",
		morning: "morning",
	} satisfies Record<HeaderPart, string>,
	reflect: "Reflect",
	rekindle: {
		ask: "Use 1 streak saver",
		chip: "Tap to rekindle",
		desc: (n: number) =>
			`Your ${n}-day streak went quiet. You can rekindle it until tonight.`,
		failed: "Couldn't rekindle it. Try again.",
		gone: "That streak can't be rekindled any more.",
		label: (n: number) => `${n}-day streak went quiet. Tap to rekindle`,
		notNow: "Not now",
		quiet: (n: number) => `Your ${n}-day streak went quiet`,
		title: "The embers are still warm",
	},
	streakHint: "Opens You",
	streakLabel: (n: number) => (n === 1 ? "1 day streak" : `${n} day streak`),
	title: "Today",
	word: {
		eyebrow: "TODAY'S WORD",
		fallback:
			"Curated lines for the day, and the ones your own sessions left behind.",
		label: "Open daily quotes",
		sub: "Chosen for you · tap to reply",
		title: "A word for today",
	},
	xolacers: {
		hint: "Shows the Xolacers you can ask",
		line: (here: number) => {
			if (here === 0) {
				return "Xolacers reply within a day";
			}
			return here === 1
				? "1 Xolacer is here now"
				: `${here} Xolacers are here now`;
		},
		title: "Rather talk to a person?",
	},
} as const;
