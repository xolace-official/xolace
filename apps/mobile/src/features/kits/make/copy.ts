import { KIT_LIMITS } from "@xolace/backend/shared";

const CHANGING_IT =
	"Your own copy changes when you save. Nobody else's does until you send the link again.";
const CHANGING_A_SHELF_KIT =
	"Your own copy changes when you save. Everyone else keeps the version on the shelf until we've checked the new one.";
const CHANGING_A_DELISTED_KIT =
	"Your own copy changes when you save. Nobody else gets it until you send it for review and we approve it.";
const FROM_THE_KIT =
	"This starts from the kit you have, which stays as it is. Change anything, or save it.";

/** Every string in making a kit (#1191). */
export const MAKE_KIT = {
	add: {
		cancel: "Cancel",
		menu: {
			exercise: "An exercise",
			own: "Your own step",
			piece: "A piece for this kit",
			read: "A Lantern read",
			reflection: "A reflection",
			vent: "A vent",
			xolacer: "A Xolacer by specialty",
		},
		open: "Add something else",
		title: "Add to this kit",
	},
	/** Their "for when…" line reads as a crisis (#1239): the care sheet, as pieces have it. */
	care: {
		body: "These words sound like you're carrying something really heavy. Before we make your kit, can we make sure you're okay?",
		breathe: "Breathe with me first",
		notNow: "Not right now",
		show: "Show me who I can talk to",
		talk: "Talk to a Xolacer",
		title: "I hear you.",
	},
	closed: "Kits aren't available right now",
	/** Remixing or changing a kit that's gone since: no reason, as on its page. */
	closedRemix: "This kit isn't available anymore",
	content: {
		empty: "Nothing here yet.",
		exercise: "Add an exercise",
		minutes: (n: number) => `${n} min`,
		none: "Nothing matches that.",
		noPieces: "Pieces you make show up here once they're ready.",
		piece: "Add a piece",
		pieceLine: "Whoever adds your kit can play it. It stays yours.",
		pieceMaking: "Still being made",
		read: "Add a Lantern read",
		search: "Search Lantern",
		xolacer: "Add a Xolacer",
		xolacerLine: "Whoever adds your kit is matched with someone on the day.",
	},
	/** What an item from Xolace says until its maker changes it. */
	defaults: {
		exercise: {
			howToTell: "Your body feels a little quieter",
			whenToUse: "When you need a few steady minutes",
		},
		piece: {
			howToTell: "You're breathing a little slower by the end",
			name: "A piece I made",
			whenToUse: "When you want something to listen to",
		},
		read: {
			howToTell: "Something in it stays with you",
			whenToUse: "When you want someone else's words for it",
		},
		reflection: {
			howToTell: "It makes a bit more sense written down",
			name: "Write it down",
			whenToUse: "When you want to make sense of it",
		},
		vent: {
			howToTell: "You feel lighter for having said it",
			name: "Say it out loud",
			whenToUse: "When it needs to come out",
		},
		xolacer: {
			howToTell: "You feel less alone with it",
			name: (label: string) => `Talk to someone about ${label.toLowerCase()}`,
			whenToUse: "When you'd rather not carry it on your own",
		},
	},
	done: "Done",
	drafting: "Putting your kit together…",
	failed: "Couldn't put your kit together.",
	footer: {
		addMore: (n: number) => `Add ${n} more to continue`,
		inKit: (n: number) => `${n} in your kit`,
	},
	full: `A kit holds ${KIT_LIMITS.itemsMax} at most. Take one out first.`,
	item: {
		add: "Add",
		addHowToTell: "Add how you can tell it worked",
		addNote: "Add a note from you",
		addWhenToUse: "Add when to use it",
		cancel: "Cancel",
		collapse: "Hide details",
		edit: "Edit",
		editTitle: "Edit item",
		expand: "Show details",
		howToTell: {
			example: "e.g. My shoulders drop by the time I'm back",
			hint: "What feels different after. Helps you notice it working.",
			label: "How you can tell it worked",
		},
		name: {
			example: "e.g. Walk round the block twice",
			hint: "Short, like a to-do. Something you can do in the moment.",
			label: "What to do",
		},
		needsBoth: "Fill in what to do and when to use it to add it.",
		needsWhen: "Say when to use it to save.",
		note: {
			example: "e.g. I do this in the library toilets. Nobody knows.",
			hint: "Why it helped you. Shows with this item to anyone who has the kit.",
			label: "A note from you",
		},
		optional: "Optional",
		own: "Your own step",
		putIn: (name: string) => `Put in ${name}`,
		save: "Save",
		steps: "Steps",
		takeOut: (name: string) => `Take out ${name}`,
		whenToUse: {
			example: "e.g. When my chest goes tight before an exam",
			hint: "The moment it's for. Xolace offers it when that moment comes.",
			label: "When to use it",
		},
	},
	/** In the piece sheet: opens Make with the kit's "for when…" in it (#1239). */
	makePiece: "Make a piece for this kit",
	missing: {
		name: "Give your kit a name to save it.",
		pick: "Say when to use each item to save it.",
		tooFew: `A kit needs at least ${KIT_LIMITS.itemsMin} things.`,
		when: "Say when your kit is for to save it.",
	},
	offer: {
		body: (names: readonly string[], more: number) => {
			const said = `${names.join(", ")} and ${more} more`;
			return `${said.charAt(0).toUpperCase()}${said.slice(1)} keep helping you. Put them together, for the next time you need them.`;
		},
		button: "Make them a kit",
		title: "What works for you",
	},
	/** Getting a kit of theirs ready to change (#1243). */
	opening: "Opening your kit…",
	overview: {
		/** Where the draft came from, by the way in. */
		drafted: {
			edit: CHANGING_IT,
			remix: FROM_THE_KIT,
			scratch:
				"Xolace picked what might fit. Change anything, or save it as it is.",
			tools:
				"Xolace drafted this from what keeps helping you. Change anything, or save it as it is.",
		},
		items: (n: number) => (n === 1 ? "1 item" : `${n} items`),
		nameIt: "Name your kit",
		save: "Save kit",
		saving: "Saving…",
		toLookAt: (n: number) => `${n} to look at`,
		undrafted: {
			edit: CHANGING_IT,
			editDelisted: CHANGING_A_DELISTED_KIT,
			editOnShelf: CHANGING_A_SHELF_KIT,
			remix: FROM_THE_KIT,
			scratch:
				"Xolace couldn't pick anything this time. Put in what helps you, and give it a name.",
			tools:
				"These are the things that help you. Say when they're for and give them a name.",
		},
		walk: "Walk me through it",
		whenIsIt: "When is it for?",
		words: {
			edit: "Xolace looks over the words when you send the link.",
			editOnShelf: "Xolace looks over the words when you send it for review.",
			kept: (n: number) =>
				`You kept your own words on ${n}. Fine for a kit just for you.`,
			tidy: "Every item makes sense to someone who isn't you.",
			toLookAt: "Some items mention things only you know.",
			unchecked: "Xolace couldn't look over the words this time.",
			unread: "Xolace hasn't looked over the words you wrote yourself.",
		},
	},
	retry: "Try again",
	save: {
		changed:
			"You changed this kit somewhere else since. Open it again to edit the newest one.",
		closed: "Kits aren't available right now.",
		failed: "Couldn't save your kit. Try again.",
		full: "This kit has been changed as many times as a kit can be. Make a new one to keep going.",
		invalid: "Something in your kit is too long or missing. Check each step.",
		too_many: "You've saved a lot today. Try again tomorrow.",
		unavailable: "One of your items isn't in Xolace anymore. Take it out.",
	},
	saved: {
		body: "Its items are your tools now, so Xolace can bring one up when the moment comes.",
		changes: "Changes saved",
		done: "Done",
		open: "See your kit",
		share: {
			body: "Only if you want to. You can share it any time from your kits.",
			title: "Someone else might need this",
		},
		title: "Saved to your kits",
	},
	start: {
		line: "Xolace picks a few things that fit. You choose what stays.",
		next: "Next",
	},
	steps: {
		name: {
			cover: "Cover",
			coverLabel: (key: string) => `${key} cover`,
			label: "Name and cover",
			placeholder: "Name your kit",
			title: "Name it",
		},
		next: "Next",
		pick: {
			/** Each part's title, by where its items are from. */
			from: {
				kit: "From the kit",
				xolace: "From Xolace",
				yours: "Things that help you",
			},
			label: "What's in it",
			line: "Tap one to see or change it. The circle puts it in.",
			title: "What goes in it?",
		},
		saveNow: "Looks good, save",
		when: {
			label: "For when",
			line: "What's it about? Pick up to three.",
			placeholder: "The night before an exam, when…",
			title: "When is this kit for?",
		},
		words: {
			edit: "Edit",
			keepMine: "Keep mine",
			label: "The words",
			last: "Last one",
			left: (n: number) => `${n} left`,
			line: "So it makes sense to someone who isn't you. Skip this if the kit is just for you.",
			reachOut: "Becomes a reach out: each person picks their own someone.",
			suggests: "Xolace suggests",
			takeXolaces: "Use Xolace's",
			title: "Tidy the words",
			why: {
				names_condition:
					"This names a health condition. Plain words for how it feels help more people.",
				names_person: "This names someone only you know.",
			},
			yours: "Yours",
		},
	},
	title: "Make a kit",
	titleEdit: "Edit your kit",
	tooFew: `Xolace needs to know at least ${KIT_LIMITS.itemsMin} things that help you first.`,
} as const;
