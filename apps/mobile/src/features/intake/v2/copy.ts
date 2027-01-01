export const INTAKE_COPY = {
	ask: {
		hello: "Hey, I'm Flux.",
		micLabel: "Talk instead of typing",
		notQuite: "Not quite",
		placeholder: "Tell Flux anything…",
		privacy: "Flux keeps the words, never the audio.",
		question: "What's been sitting with you lately?",
		replies: [
			{
				answer: "That follows you home. Let's get it out of your head first.",
				text: "Work's been a lot",
			},
			{
				answer:
					"You don't have to yet. We'll look at it together until it has a word.",
				text: "I can't name it",
			},
			{
				answer:
					"I'm glad you said that one. You don't have to hold it by yourself here.",
				text: "I feel really alone lately",
			},
		],
		startThere: "Yes, start there",
	},
	back: "Back",
	cards: {
		fromTopics: "From what you said. Up to three.",
		guess: "The dashed one is my guess.",
		guesses: "The dashed ones are my guesses.",
		keep: "Keep this",
		picked: "Picked from what you told me.",
		right: "That's right",
		topics: "Pick up to three.",
		topicsButton: [
			"None of these",
			"Just this",
			"These two",
			"These three",
		] as const,
	},
	errors: {
		description: "Check your connection and try again.",
		label: "Couldn't finish setting up",
	},
	listen: {
		done: "I'm done",
		gettingReady: "Getting ready…",
		hint: "Go ahead, I'm listening.",
		title: "I'm listening",
	},
	name: {
		ask: "Can I call you that?",
		callMe: (name: string) => `Call me ${name}`,
		field: "What Flux should call you",
		greetings: {
			afternoon: "Good afternoon,",
			evening: "Good evening,",
			morning: "Good morning,",
		},
		hint: "Tap it to write your own. It doesn't have to be your real name.",
		keep: "That's my name",
		met: "Nice to meet you,",
		placeholder: "Your name",
		shuffle: "Another name",
	},
	skip: "Skip",
	sorting: {
		late: "Nearly ready.",
		now: "Just sorting through what you said.",
		title: "I've got it",
	},
	type: {
		failures: {
			denied: "No mic access, so let's type it instead.",
			nothing_heard: "I didn't catch that. Type it, or talk again.",
			unavailable: "Talking isn't working right now, so let's type it.",
		},
		field: "Your answer",
		placeholder: "Start anywhere…",
		send: "Send to Flux",
		talk: "Talk instead",
	},
} as const;
