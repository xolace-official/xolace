/** Every word on the What Xolace remembers screen (#1080). */
export const REMEMBER_COPY = {
	a11y: {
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
		forget: "Forget",
		save: "Save",
		undo: "Undo",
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
		corrected: "Got it. I’ll remember it that way.",
		failed: "That didn’t save. Try again in a moment.",
		forgotten: "Forgotten.",
		gone: "That one’s already gone.",
		refused: "I can’t keep that one. Leave out numbers and addresses.",
		tooLate: "It’s too late to bring that back.",
		undone: "It’s back.",
	},
} as const;
