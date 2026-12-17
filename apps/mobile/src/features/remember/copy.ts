const ENDS_IN_PUNCTUATION = /[.!?]$/u;

/** Every word on the What Xolace remembers screen (#1080) and its topic forget (#1081). */
export const REMEMBER_COPY = {
	a11y: {
		chosen: (text: string, chosen: boolean) =>
			`${text.replace(ENDS_IN_PUNCTUATION, "")}. ${chosen ? "Will be forgotten" : "Will stay"}`,
		clearDoNotRecord: (text: string) => `Let Xolace learn ${text} again`,
		correctField: "Say it the right way",
		forgotten: (text: string, days: string) => `Forgotten: ${text}. ${days}`,
		item: (text: string, mark: string, waiting: boolean) =>
			`${text}. ${mark}${waiting ? ". Waiting for you to check" : ""}`,
		itemHint: "Shows what you can do with it",
	},
	actions: {
		cancel: "Cancel",
		confirm: "That’s right",
		correct: "Correct it",
		decline: "Not right",
		/** Declining an anticipated moment also stops its check-ins (#1087). */
		declineCheckIns: "Don’t check in",
		forget: "Forget",
		save: "Save",
		showMore: "Show more",
		undo: "Undo",
	},
	doNotRecord: {
		clear: "Clear",
		note: "I won’t learn these again. Clear one and I can.",
		title: "Never learn",
	},
	empty: {
		body: "As you write, the people and things that matter to you show up here. You can check, correct or forget any of them.",
		title: "Nothing here yet",
	},
	forgotten: {
		daysLeft: (days: number) =>
			days <= 1 ? "Gone for good tomorrow" : `${days} days to undo`,
		note: "Hidden everywhere now. After 7 days nothing of it stays, and I won’t learn it again.",
		title: "Forgotten",
	},
	groups: {
		coming_up: "Coming up",
		goals: "Goals",
		helps: "What helps",
		people: "People",
		weighs: "What weighs on you",
	},
	marks: { guess: "My guess", told: "You told me" },
	memoryOff: {
		body: "Personal memory is off, so I keep nothing new. Turn it on in Privacy & Data.",
		open: "Privacy & Data",
		title: "Memory is off",
	},
	note: "Only you see this. A guess stays a guess until you say it’s right.",
	title: "What Xolace remembers",
	toast: {
		cleared: "Cleared. I can learn it again.",
		corrected: "Got it. I’ll remember it that way.",
		failed: "That didn’t save. Try again in a moment.",
		forgotten: "Forgotten.",
		gone: "That one’s already gone.",
		neverLearn: "I won’t learn it.",
		/** A correction naming something on Never learn (#1080). */
		onNeverLearn:
			"That’s on your Never learn list. Clear it there and I can keep it.",
		refused: "I can’t keep that one. Leave out numbers and addresses.",
		tooLate: "It’s too late to bring that back.",
		topic: "Say what it’s about, like “my ex”.",
		undone: "It’s back.",
	},
	topic: {
		ask: "What should I forget?",
		cantReach: "Xolace can’t be reached right now. Try again in a moment.",
		confirm: {
			many: (count: number) => `Forget these ${count}`,
			none: "Just never learn it",
			one: "Forget this one",
		},
		entry: "Forget a topic",
		entryHint: "Say what it’s about, and see what goes first",
		named: (topic: string) => `About “${topic}”`,
		never: (topic: string) =>
			`I’ll also never learn anything about “${topic}” again.`,
		nothing:
			"Nothing I remember is about that. I can still make sure I never learn it.",
		nothingNamed: "Say what it’s about, like “my ex” or “my old job”.",
		offline: "You’re offline. You can forget it once you’re back online.",
		placeholder: "what I said about my ex",
		preview: "Show what goes",
		title: "Forget a topic",
		undo: "You can undo it for 7 days.",
		untick: "Untick anything that should stay.",
	},
} as const;
