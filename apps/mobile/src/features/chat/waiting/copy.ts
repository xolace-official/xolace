import { ASKING } from "../asking/copy";

/** A seeker's own requests, over their chats, and what became of them (§8.7). */
export const WAITING = {
	/** A screen reader's, as a request they were waiting on turns into a chat. */
	accepted: (name: string) => `${name} accepted. Your chat is in the list.`,
	close: "Close",
	declined: {
		line: "You can ask someone else.",
		sheet: "You can ask someone else whenever you're ready.",
		title: (name: string) => `${name} couldn't take this one on`,
	},
	/** The same of a Xolacer whose account is deleted, who has no name to say. */
	deleted: {
		declined: "This Xolacer couldn't take this one on",
		expired: "Your request ran out",
		expiredSheet: "There was no answer in 48 hours.",
	},
	expired: {
		line: "There was no answer in 48 hours.",
		sheet: (name: string) =>
			`There was no answer in 48 hours. ${name} may just have been busy.`,
		title: (name: string) => `Your request to ${name} ran out`,
	},
	find: ASKING.refused.ways.others,
	seePage: (name: string) => `See ${name}'s page`,
	waiting: {
		left: (left: string) => `${left} to answer · we'll let you know`,
		sheet:
			"They choose whether to accept, and it may take a while. If there's no answer in 48 hours, it runs out and you can ask again. Either way, we'll let you know.",
		sheetTitle: (name: string) => `${name} has your request`,
		soon: "Less than a minute left to answer",
		spoken: (left: string) => `${left} to answer`,
		title: (name: string) => `Waiting on ${name}`,
	},
} as const;
