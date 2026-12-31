import { OUT_OF_TALK_TIME } from "@/lib/talk/talk-time";

export const COPY = {
	care: {
		a11y: {
			email: (name: string, value: string) => `Email ${name}, ${value}.`,
			phone: (name: string, value: string) => `Call ${name}, ${value}.`,
			text: (name: string, value: string) => `${name}, ${value}`,
			url: (name: string) => `Open ${name}.`,
		},
		act: { email: "Email", phone: "Call", text: "", url: "Open" },
		back: "Back",
		body: "What you're carrying sounds heavier than a regular hard day. You don't have to hold it alone. There are people trained for moments like this.",
		breath: {
			idle: ["Hold to breathe in", "Let go whenever you like"],
			in: ["Breathe in", "Keep holding"],
			out: ["Breathe out", "Let it go by itself"],
		},
		breathe: "Breathe with me first",
		notNow: "Not right now",
		resTitle: "People who answer",
		seen: "I've seen these",
		show: "Show me who I can talk to",
		title: "I hear you.",
	},
	chrome: {
		close: "Close, your draft is kept",
		closeHeard: "Close",
		closeWaiting: "Step away, it keeps going",
		help: "Get help now",
		labels: {
			heard: "",
			land: "Thinking",
			mirror: "The mirror",
			next: "Where next",
			wait: "Thinking",
			write: "Reflect",
		},
	},
	dictation: {
		upsell: {
			body: "Your phone can already write down what you say. Xolace+ catches it more closely: the pauses, the names, the way you actually talk. Either way, it's yours to edit before you send it.",
			notNow: "Not now",
			title: "Sharper dictation",
			upgrade: "Upgrade to Xolace+",
		},
	},
	heard: {
		body: "It's saved in Moments whenever you want to come back.",
		days: "days",
		next: "Continue",
		title: { evening: "Heard.", late: "Heard. Rest if you can." },
	},
	mirror: {
		aiLabel: "Written by AI",
		capHint: "That’s two tries. You can leave it here.",
		first: "First",
		fromTalk: (companion: string) => `From your talk with ${companion}`,
		hint: "Not quite? Drag the line that missed.",
		label: "THE MIRROR",
		leaveIt: "Leave it here. It still counts.",
		lineAction: "This part missed",
		moreTalkTime: "More talk time",
		notQuite: "Not quite",
		outOfTalkTime: OUT_OF_TALK_TIME,
		pause: "Pause",
		pickHint: "Which part missed? Tap it.",
		readAloud: "Read it aloud",
		revised: "Revised",
		sayMore: "Say more",
		sayMoreHelps:
			"Recommended: add more so the mirror has something to work with",
		takenFrom: "Taken from your words above",
		tapLine: "Tap the line that missed",
		thatsIt: "That's it",
	},
	next: {
		/** The tile that replaces "Sit with this" when a kit item is offered (#1251). */
		kitItem: (name: string) => `Try ${name}`,
		mirrorLabel: "THE MIRROR",
		paths: [
			{
				id: "solo",
				sub: "A quiet space to breathe",
				title: "Sit with this",
			},
			{
				id: "peers",
				sub: "See what others have shared",
				title: "You're not alone",
			},
			{
				id: "exit",
				sub: "Leave it here. It's kept.",
				title: "I just needed to say it",
			},
		],
		/** On "You're not alone" when someone's words are close (#1396). */
		peerLine: (line: string) => `“${line}”`,
		/** The whole line, as a screen reader isn't short of room. */
		peerLineA11y: (line: string) =>
			`You're not alone, someone shared: “${line}”`,
		spaceName: {
			cancel: "Not now",
			desc: "A soft label, just for you. You can change it anytime in settings.",
			field: "Name",
			save: "Save",
			title: "Want to give this space a name? It's yours.",
		},
		sub: "Pick whichever feels right.",
		title: "Where to from here?",
		whatHappened: {
			options: [
				{ id: "mirror_kept_missing", label: "The mirror kept missing" },
				{ id: "figured_it_out", label: "I found it myself" },
				{ id: "needed_to_vent", label: "I just needed to express it" },
			],
			title: "What happened?",
		},
	},
	notQuite: {
		cancel: "Cancel",
		closer: "What’s closer?",
		missing: "What’s missing?",
		placeholder: "Help me understand better…",
		reasons: [
			{
				id: "wrong_emotion",
				label: "Wrong feeling",
				placeholder: "What does it feel like, really?",
			},
			{
				id: "too_surface_level",
				label: "Too surface-level",
				placeholder: "What’s underneath it?",
			},
			{
				id: "close_but_not_quite",
				label: "Close, not quite",
				placeholder: "What’s the part it missed?",
			},
			{
				id: "missed_the_main_thing",
				label: "Missed the main thing",
				placeholder: "What’s the main thing?",
			},
		],
		sayMorePlaceholder: "Add what’s missing…",
		send: "Send",
	},
	wait: {
		backOnline: "I’m back online",
		cantReach:
			"Can’t reach Xolace right now. This picks up again when it’s back.",
		failed: "Something went wrong.",
		/** The words haven't gone: they do only while Reflect is open, and no session is. */
		held: {
			cantReach:
				"Can’t reach Xolace right now. Keep Reflect open and your words will go when it’s back.",
			card: "If you close Reflect, or an earlier reflection is still open, your words will wait here as a draft.",
			offline:
				"You’re offline. Keep Reflect open and your words will go when you’re back.",
			slow: "This is taking longer than usual. Keep Reflect open and your words will go as soon as they can.",
		},
		keepsGoing: "It keeps going. Today will show when it’s ready.",
		keepWaiting: "Keep waiting",
		limitMore: "Xolace+ raises the hourly limit.",
		offline: "You’re offline. This picks up again when you’re back.",
		rejected:
			"This is something I can't reflect back here. If it's weighing on you, talking to someone can help.",
		seePlus: "See Xolace+",
		slow: "This is taking longer than usual. I’m still with it. You can step away and I’ll keep it on Today.",
		stages: [
			"Taking this in…",
			"Holding this next to what you’ve shared before…",
			"Finding the words…",
		],
		startOver: "Start over",
		stepAway: "Step away",
		stepAwayLink: "Step away, I'll keep this",
		talkToSomeone: "Talk to someone",
		tryAgain: "Try again",
		unreachableCard:
			"Nothing is lost. You can close Reflect and come back to it.",
		unreadHelp: "If it’s weighing on you, talking to someone can help.",
		yourWords: "YOUR WORDS",
	},
	write: {
		askElse: "Ask me something else",
		cancelled: "Cancelled. Nothing was kept.",
		cancelTake: "Cancel, nothing is kept",
		draftKept: "Draft kept on the card",
		draftStillHere: "Your draft is still here",
		fourIsPlenty: "Four is plenty",
		letGoCancel: "Let go to cancel",
		letGoLock: "Let go to lock",
		listening: "Listening",
		locked: "Locked",
		nudge: {
			evening: "There’s no rush. Let it come.",
			late: "No rush. One line is enough tonight.",
		},
		placeholders: {
			evening: [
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
			evening: "What’s sitting with you right now?",
			late: "What’s carrying over?",
		},
		send: "Let it out",
		speakHint: "Hold and talk. Slide up to cancel, or right to lock.",
		speakLabel: "Hold to speak",
		stopHint: "Keeps what you said.",
		stopLabel: "Stop listening",
		tapClose: "Or just tap what feels close",
		wordsStay: "The words stay, the audio doesn’t",
		writingDown: "Writing it down…",
	},
} as const;

export type NotQuiteReason = (typeof COPY.notQuite.reasons)[number]["id"];
export type PathId = (typeof COPY.next.paths)[number]["id"];
