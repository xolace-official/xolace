import type { KIT_CONSENT_VERSIONS } from "@xolace/backend/shared";

/** Which wording of `consents` below the maker is shown (`consent-version.test.ts` pins it). */
export const CONSENT_VERSION =
	"shelf.v1" satisfies (typeof KIT_CONSENT_VERSIONS)[number];

/** Every string on putting a kit on the shelf (#1244). */
export const KIT_SUBMIT = {
	/** Why it can't go up now, whatever they do on this screen. */
	blocked: {
		age_required: {
			body: "The shelf is for people 18 and over, so we need your date of birth first.",
			button: "Add your date of birth",
			title: "When were you born?",
		},
		age_restricted: {
			body: "Putting a kit on the shelf is for people 18 and over. You can keep making and using your own.",
			title: "The shelf isn't open to you yet",
		},
		already_reviewed: {
			body: "The team has already looked at this version. Change the kit, then send it again.",
			button: "Edit your kit",
			title: "Change it first",
		},
		content_unavailable: {
			body: "Something in this kit isn't in Xolace anymore. Take it out, then send it again.",
			button: "Edit your kit",
			title: "One item is gone",
		},
		item_taken_down: {
			body: "Something in this kit was taken down. Edit the kit to take it out, then send it again.",
			button: "Edit your kit",
			title: "Something was taken down",
		},
		maker_paused: {
			body: "You can't put kits on the shelf right now. The kits you have stay yours.",
			title: "Not right now",
		},
		one_waiting: {
			body: "You have a kit in review already. You can send this one once we've looked at it.",
			title: "One at a time",
		},
		rejected: {
			body: "The team decided this kit, or the one it was made from, won't go up. It's still yours to use.",
			title: "This one isn't going on the shelf",
		},
	},
	/** `rejected`, while they may still ask about it (#1245). */
	blockedAppeal: "You can ask us to look again, once.",
	/** `already_reviewed`, when the team asked for changes: how they're named may be all of it. */
	blockedCredit: {
		body: "The team has already looked at this version. Change the kit, or how you're named on it, then send it again.",
		button: "Change your name or campus",
	},
	/** Something in it mentions what only they know: each must change first. */
	change: {
		cancel: "Cancel",
		edit: "Edit",
		forWhen: "For when",
		line: "These mention something only you know, so they won't make sense to someone else. Change each one to go on.",
		name: "The kit's name",
		save: "Save",
		slot: "Who to reach",
		step: (n: number) => `Step ${n}`,
		title: "Change these first",
		why: "This mentions something only you know.",
	},
	/** Shown word for word; a change here is a new `CONSENT_VERSION`. */
	consents: {
		everyone: "Anyone on Xolace, and anyone with the link, will see this kit.",
		/** A Xolacer's, since the credit on it opens their profile (#1246). */
		everyoneXolacer:
			"Anyone on Xolace, and anyone with the link, will see this kit. It links to my Xolacer profile, and my profile lists it.",
		health: "It may reveal something about my health.",
		licence: "I give Xolace a licence to show it.",
		licencePiece:
			"I give Xolace a licence to show it, and to play the piece I made in it.",
		title: "Before it goes up",
	},
	credit: {
		campus: "Your campus",
		campusHint: "Only if you want it to show.",
		name: "Your first name",
		nameExample: "Efua",
		nameHint: "It shows on the kit, so people know who made it.",
	},
	/**
	 * On their kit's page while it's delisted (#1247). After a report, never why or
	 * who: nobody has looked at it yet.
	 */
	delisted: {
		/** By an item that was taken down (#1248), which editing leaves out. */
		item: {
			link: "Edit your kit, which leaves it out, then send it for review. Its link opens again once we approve it. Everyone's copy lost that item.",
			shelf:
				"Edit your kit, which leaves it out, then send it for review. It goes back once we approve it. Everyone's copy lost that item.",
			title: (item: string) => `We took “${item}” out of your kit`,
		},
		link: {
			report: {
				body: "Its link opens nothing until we've looked, within a day. People who added it keep their copy.",
				title: "Your link is closed while we look at a report",
			},
			team: {
				body: "Change it, then send it for review. Its link opens again, and it goes on the shelf, once we approve it. People who added it keep their copy.",
				/** When they can't put it on the shelf: only its link opens again. */
				bodyLink:
					"Change it, then send it for review. Someone on the team reads it within 3 days, and its link opens again once we approve it. People who added it keep their copy.",
				title: "We closed your kit's link",
			},
		},
		/** In place of what to do next, while their submissions are paused (#1248). */
		paused:
			"Your shelf submissions are paused, so this one stays off for now. You can still change it.",
		shelf: {
			report: {
				body: "No one new can find it until we've looked, within a day. People who added it keep their copy.",
				title: "Off the shelf while we look at a report",
			},
			team: {
				body: "Change it, then send it for review. It goes back once we approve it. People who added it keep their copy.",
				title: "We took your kit off the shelf",
			},
		},
	},
	failed: "Couldn't send it. Try again.",
	/**
	 * On a remix of theirs with words from a kit or an item that was taken down
	 * (#1248): never why, which only its maker is told.
	 */
	heldBack: {
		body: "Some of it came from something we took down. You can keep using it. Before you can share it:",
		forWhen: 'Change its "For when" line',
		item: (name: string) => `Take out “${name}”`,
		name: "Change its name",
		title: "This one can't be shared yet",
	},
	/** What's still to do, under a button that waits for it. */
	left: {
		consents: "Agree to all three to send it.",
		looking: "Looking over the words…",
		name: "Add your first name to send it.",
		words: "Change the words above to send it.",
	},
	load: { failed: "Couldn't open this. Try again.", retry: "Try again" },
	/** On their shelf kit's page, once they've changed it (#1245). */
	newVersion: {
		body: "People still see the version before. Send yours when it's ready.",
		title: "Your changes aren't on the shelf yet",
	},
	/**
	 * On a shelf kit of theirs with nothing left that opens (#1245). A review's own
	 * words then can't say the version before is still up, so `review` is by state.
	 */
	nothingLeft: {
		body: "Nothing in it opens anymore, so only people who already have it can see it. Swap what's gone, then send it for review. It opens again once we approve it.",
		review: {
			update_changes_asked: "Change it, then send it again.",
			update_rejected: "You can change yours and send that.",
			update_waiting:
				"Someone on the team is reading it, within 3 days. To change it, take it back first.",
		},
		title: "Your kit is closed for now",
	},
	preview: {
		line: "This is everything people will see.",
		title: "On the shelf",
	},
	/** The menu's, and this screen's title. */
	put: "Put it on the shelf",
	/** The menu's, and this screen's title, for a new version of one that's on it (#1245). */
	putUpdate: "Send your changes for review",
	/** On their kit's page: where the review stands. */
	review: {
		again: "Send it again",
		appeal: "Ask for another look",
		appeal_rejected: {
			body: "Someone else read it this time, so this is our last word on it. It's still yours to use.",
			title: "We looked again, and it's still a no",
		},
		appeal_waiting: {
			body: "Someone else on the team is reading it, within 3 days. Taking it back uses up your one ask.",
			title: "We're taking another look",
		},
		appealUsed:
			"You asked for another look, then took it back. You could only ask once.",
		changes_asked: {
			body: "Change it, then send it again.",
			title: "We asked for a change",
		},
		content_changes_asked: {
			body: "Swap it or take it out, then send your kit again. It stays on the shelf meanwhile.",
			title: "One item is gone",
		},
		edit: "Edit your kit",
		/** A delisted kit's fix, sent for its link alone (#1247). */
		link_rejected: {
			body: "It's still yours to use.",
			title: "This kit's link stays closed",
		},
		rejected: {
			body: "It's still yours to use.",
			title: "This one isn't going on the shelf",
		},
		takeBack: "Take it back",
		takeBackDone: "You took it back",
		takeBackFailed: "Couldn't take it back. Try again.",
		update_changes_asked: {
			body: "The version before stays on the shelf. Change yours, then send it again.",
			title: "We asked for a change to your new version",
		},
		update_rejected: {
			body: "The version before stays on the shelf. You can change yours and send that.",
			title: "Your new version isn't going up",
		},
		update_waiting: {
			body: "Someone on the team is reading it, within 3 days. People see the version before until then. To change it, take it back first.",
			title: "New version in review",
		},
		waiting: {
			body: "Someone on the team is reading it, within 3 days. To change it, take it back first.",
			title: "In review",
		},
	},
	/** A short form of `docs/support-kits/review-rules.md`. */
	rules: {
		lines: [
			"Nothing that encourages, promotes or teaches suicide, self-harm or eating disorders. What helped you through is fine.",
			"No eating less, no extreme cold, and nothing about starting, stopping or changing medication.",
			"No supplements, herbs, alcohol, drugs or caffeine as a fix.",
			"No health condition as what it's for, and no calling it therapy or treatment.",
			"No one else named, or easy to work out.",
		],
		title: "What the team checks",
		who: "Someone on the team reads it within 3 days. You'll hear in the app either way.",
	},
	/** Why this try didn't go. */
	say: {
		changed: "Your kit changed since. Look it over again.",
		closed: "This kit can't go on the shelf right now.",
		consent: "Update Xolace to put a kit on the shelf.",
		content: "Some words in this kit can't go on the shelf.",
		full: "This kit can't take more changes. Make a new kit to change it.",
		invalid_name: "Just your first name: one word, in letters.",
		kept_wording: "Some words still need changing.",
		save: "Couldn't save your changes. Something may be too long or missing.",
		too_many: "You've sent a few today. Try again tomorrow.",
		unavailable: "Couldn't check the kit's words just now. Try again in a bit.",
	},
	send: "Send it for review",
	sending: "Checking and sending…",
	sent: "Sent. We'll look within 3 days.",
	/** On their kit's page once it's taken down (#1248). */
	takenDown: {
		body: "It's gone from everyone who had it, and its link is closed for good.",
		title: "We took this kit down",
	},
	unread:
		"Xolace couldn't look over the words this time. It tries again when you send it.",
} as const;
