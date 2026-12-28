import { ERROR_CODES } from "@xolace/backend/shared";
import { COPY } from "../copy";

const plural = (count: number, one: string) =>
	`${count} ${one}${count === 1 ? "" : "s"}`;

/** Finding a Xolacer and asking them for a chat (`docs/plan/chat-v1.md` §8.7). */
export const ASKING = {
	again: "You can ask again",
	/** On a card, whose name is above it. */
	card: {
		accepted: "Talking",
		expired: "Your last request ran out",
		left: "Your chat can't be opened again",
	},
	done: "Done",
	/** The roster's title, and what opens it. */
	find: "Find a Xolacer",
	/** The page's button, and what is said over it. */
	footer: {
		ask: "Ask to talk",
		askAgain: "Ask again",
		expired: (name: string) =>
			`Your last request ran out without an answer. ${name} may just have been busy.`,
		open: "Open chat",
		resting: "Your chat is resting. You can pick it back up.",
		sent: "Request sent",
		sentNote: (name: string) =>
			`${name} can accept when they're ready. We'll let you know.`,
	},
	/** How long a request has left. */
	left: {
		hours: (count: number) => `${count}h left`,
		minutes: (count: number) => `${count} min left`,
		soon: "less than a minute left",
		spoken: {
			hours: (count: number) => `${plural(count, "hour")} left`,
			minutes: (count: number) => `${plural(count, "minute")} left`,
		},
	},
	page: {
		gone: {
			body: "Their profile may have been unpublished. There are others on the roster.",
			title: "This Xolacer isn't here",
		},
		loading: "Loading their profile",
		privacy: "Private between you two. It's never linked to your reflections.",
		rated: (rating: number, count: number) =>
			`★ ${rating.toFixed(1)} · ${plural(count, "conversation")} rated`,
		ratedSpoken: (rating: number, count: number) =>
			`Rated ${rating.toFixed(1)} out of 5 across ${plural(count, "conversation")}`,
		self: "This is how your profile looks to everyone else.",
		since: (when: string) => `Xolacer since ${when}`,
		who: (name: string) =>
			`${name} is a trained peer Xolacer, not a therapist. No diagnoses, no clinical advice.`,
	},
	/** Shown before the first ask only. Each is a promise: change one only with the code behind it. */
	primer: {
		count: (at: number, of: number) => `${at} of ${of}`,
		next: "Next",
		pages: {
			help: {
				body: "Something urgent? In any chat, tap the red lifebuoy at the top.",
				spoken:
					"Something urgent? In any chat, tap the Get help now button at the top.",
				title: "Help is always there",
			},
			person: {
				body: "A trained peer, not a therapist. They choose whether to accept, and it may take a while.",
				spoken: undefined,
				title: "A real person",
			},
			private: {
				body: "It's between you two, and never linked to your reflections. AI checks messages for safety. Staff only see part of a chat if that check, or one of you, reports it.",
				spoken: undefined,
				title: "It's private",
			},
		},
		send: "Send request",
	},
	/** Why they can't ask, with what to do instead. */
	refused: {
		adultsOnly: {
			body: COPY.requests.failed.adultsOnly,
			title: "You can't ask for a chat",
		},
		banned: {
			body: COPY.notSent.reasons[ERROR_CODES.chatBanned],
			title: "You can't ask for a chat",
		},
		cooldown: {
			body: (name: string, when: string) =>
				`${name} couldn't take this one on. You can ask again ${when}.`,
			title: "Not right now",
		},
		left: {
			body: "Your chat has ended and can't be opened again.",
			title: (name: string) => `You can't ask ${name} again`,
		},
		notTaking: {
			body: (name: string) => `${name} can't take on anyone new right now.`,
			title: "Not taking new chats",
		},
		pendingLimit: {
			body: "When one of them answers, or a request runs out after 48 hours, you can ask someone else.",
			title: (max: number) => `You're waiting on ${plural(max, "Xolacer")}`,
		},
		restricted: {
			body: (when: string) => `You can ask again from ${when}.`,
			later: COPY.notSent.reasons[ERROR_CODES.chatNotLive],
			title: "You can't ask for a chat right now",
		},
		seekerLimit: {
			body: "When one of them rests or ends, you can ask someone new.",
			title: (max: number) => `You've got ${plural(max, "chat")} going`,
		},
		ways: {
			chats: "See your chats",
			others: "Find someone else",
			requests: "See your requests",
		},
	},
	roster: {
		empty: {
			body: "Xolacers are still settling in. They'll show up here as they arrive. Check back soon.",
			title: "No one's here just yet",
		},
		everyone: "Everyone",
		filterSpoken: (label: string) => `Show ${label}`,
		full: "Full right now",
		hereNow: "Here now",
		intro:
			"Trained peers, not therapists or AI. Ask one, and they answer when they can.",
		loading: "Loading Xolacers",
		newXolacer: "New Xolacer",
		noMatch: {
			body: "Try another tag, or browse everyone.",
			browse: "Browse everyone",
			title: "Nobody's listed that right now",
		},
		rating: (rating: number) => `★ ${rating.toFixed(1)}`,
		repliesInADay: "Replies within a day",
	},
	/** After the ask, when the sheet has closed or stays. */
	toast: {
		failed: {
			body: COPY.settings.failed.body,
			title: "Couldn't send your request",
		},
		sent: {
			body: (name: string) => `We'll let you know when ${name} answers.`,
			title: "Request sent",
		},
	},
	when: {
		today: (time: string) => `today at ${time}`,
		tomorrow: (time: string) => `tomorrow at ${time}`,
	},
} as const;
