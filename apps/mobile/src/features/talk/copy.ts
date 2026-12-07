import { OUT_OF_TALK_TIME, PLUS_TALK_MINUTES } from "@/lib/talk/talk-time";

export const TALK_COPY = {
	kept: {
		ai: (name: string) =>
			`${name} is an AI, part of Xolace. This talk is remembered with your reflections.`,
		end: (name: string) =>
			`You can end whenever you like, from the menu up top or just tell ${name} you want to end here. Stop wherever feels right; you don't have to go deeper than you want.`,
		full: "A talk lasts up to 15 minutes.",
		gotIt: "Got it",
		mirror:
			"When you finish, the whole talk becomes your mirror, like any reflection.",
		privacy:
			"Your talk is saved as text in Xolace, like a reflection, and goes when you delete your data. We don't keep a recording. Our voice provider is set to keep nothing and we ask it to delete its copy as soon as you finish.",
		speak: "Speak whenever you like, or type. Both land in the same talk.",
		sub: "What a talk is, and what’s kept",
		title: "Before you talk",
	},
	live: {
		cantOpen: (type: string) =>
			type === "phone"
				? "Unable to open dialer. Please dial manually."
				: "Unable to open that. Please try it yourself.",
		clock: (presence: string, clock: string) => `${presence} · ${clock} left`,
		ended: "Ended. Your mirror waits in Moments",
		endFailed: "The talk couldn't end just now. Try again in a moment.",
		endMirror: "End and make my mirror",
		help: "Get help now",
		helpMore: "More help, in your country",
		helpPeople: "People who can help right now",
		justEnd: "Just end",
		leave: {
			body: "Your mirror can come now. Or just end: your mirror waits in Moments.",
			keep: "Keep talking",
			mirror: "Make my mirror",
			title: "End this talk?",
		},
		listening: "Listening",
		menuHead: (minutes: number) => `${minutes} min left in this talk`,
		micOff: "Mic off",
		mirrorLater: "Your mirror waits in Moments",
		mute: "Mute mic",
		placeholder: (name: string) => `Speak or message ${name}`,
		send: "Send",
		smiles: "Smiles back",
		spoken: "spoken",
		unmute: "Unmute mic",
		views: [
			{ id: "conversation", label: "Conversation" },
			{ id: "companion", label: "Companion" },
		],
		you: "You",
	},
	more: {
		dismiss: "Not now",
		done: "Done",
		/** Opens the give screen (#1028). */
		giftLink: "Buy for someone else",
		ok: "OK",
		pack: {
			line: (credits: number) =>
				`${credits.toLocaleString("en-US")} credits. Never expire.`,
			title: (minutes: number) => `${minutes} talk minutes`,
		},
		plus: {
			cta: "See Xolace+",
			line: `${PLUS_TALK_MINUTES} talk minutes every month, plus everything else`,
			title: "Xolace+",
		},
		sub: {
			free: "You're out of talk time for now. Your free minutes refill on the 1st",
			loading: OUT_OF_TALK_TIME,
			plus: `You've used this month's ${PLUS_TALK_MINUTES} talk minutes. They refill on the 1st`,
		},
		subEnd: ".",
		/** Ends a sub when packs are for sale: what's bought doesn't refill, it stays. */
		subPacks: ", and minutes you buy never expire.",
		title: "More talk time",
	},
	/** The same sheet opened from a piece short of credits (#1002): credits, not minutes. */
	moreCredits: {
		pack: {
			line: "Never expire.",
			title: (credits: number) => `${credits.toLocaleString("en-US")} credits`,
		},
		plus: {
			cta: "See Xolace+",
			line: "More credits every month, plus everything else",
			title: "Xolace+",
		},
		sub: {
			free: "Your free credits refill on the 1st",
			loading: "Your credits refill on the 1st",
			plus: "This month's credits refill on the 1st",
		},
		subEnd: ".",
		subPacks: ", and credits you buy never expire.",
		title: "More credits",
	},
	start: {
		back: "Back",
		button: "Start talking",
		couldNotStart: "The talk couldn't start. Try again in a moment.",
		directness: "Directness",
		facts: {
			ai: (name: string) => `${name} is an AI, part of Xolace.`,
			full: "Up to 15 minutes. End whenever you like.",
			kept: "Kept as text with your reflections. No recording.",
			none: OUT_OF_TALK_TIME,
			some: (minutes: number) =>
				`About ${minutes} talk minutes left. End whenever you like.`,
		},
		footnote: {
			kept: "What’s kept",
			low: "You can still write a reflection any time · ",
			mic: "We’ll ask for the microphone once · ",
		},
		look: "Look",
		lookValue: (label: string, n: number, of: number) =>
			`${label}, ${n} of ${of}`,
		micOff: "Microphone is off. Turn it on in Settings to talk.",
		more: "More talk time",
		moreHint: "Shows ways to get more talk time",
		notReopenable:
			"This talk can't be picked up again right now. Its mirror is in Moments.",
		openSettings: "Open Settings",
		options: "Talk options",
		pace: "Pace",
		paceLabel: (pace: string, directness: string) =>
			`Pace ${pace}, Directness ${directness}`,
		sub: "Speak or type. When you finish, the talk becomes your mirror.",
		timeUsed: OUT_OF_TALK_TIME,
		title: (name: string) => `Talk it through\nwith ${name}`,
		voice: (name: string) => `${name} voice`,
		voiceHint: (trait: string) => `${trait}. Plays a sample.`,
	},
	style: {
		close: "Close",
		directness: [
			{ id: "gentle", label: "Gentle" },
			{ id: "balanced", label: "In between" },
			{ id: "straight", label: "Straight" },
		],
		done: "Done",
		note: (name: string) => `You can also ask ${name} to slow down mid-talk.`,
		pace: [
			{ id: "slower", label: "Slower" },
			{ id: "normal", label: "Normal" },
		],
		sub: "Kept for every talk",
		title: (name: string) => `How ${name} talks`,
	},
} as const;
