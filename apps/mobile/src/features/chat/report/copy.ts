import { COPY } from "../copy";

const notToldOfReport = (name: string) => {
	const { first, later } = COPY.somebodyGone;
	return `${name === later ? first : name} isn't told that you reported them.`;
};
const notToldOfBlock = (name: string) => `${name} isn't told you blocked them.`;
const EMERGENCY = "ask them to call their local emergency number.";

/** Reporting someone, or a message of theirs (`docs/plan/chat-v1.md` §5.4). */
export const REPORT = {
	alsoBlock: (name: string) => `Also block ${name}`,
	/** Under a block, before there is a chat for it to end. */
	block: {
		asker: (name: string) =>
			`Their request is declined, and they can't ask you again. ${notToldOfBlock(name)}`,
		xolacer: (name: string) =>
			`You won't see ${name} here again, and you two can't start a chat. ${notToldOfBlock(name)}`,
	},
	/** Beside Report, on a request and a Xolacer's page. */
	blockThem: (name: string) => `Block ${name}`,
	close: "Close",
	/** Under "I'm worried about their safety", with the way to help. */
	concern: `If they're in danger now, ${EMERGENCY}`,
	failed: {
		body: COPY.settings.failed.body,
		title: "Couldn't send your report",
	},
	/** How much of it still fits, near the end. */
	left: (count: number) =>
		`${count} ${count === 1 ? "character" : "characters"} left`,
	/** What staff get to see, and that nobody else hears of it. */
	line: {
		chat: (name: string) =>
			`Xolace's team will see the latest messages here. ${notToldOfReport(name)}`,
		message: (name: string) =>
			`Xolace's team will see this message and some of the messages around it. ${notToldOfReport(name)}`,
		page: (name: string) =>
			`Xolace's team will see this page as it is now. ${notToldOfReport(name)}`,
		/** From a request, or a chat nobody has written in: there is nothing to see. */
		person: notToldOfReport,
	},
	/** Deleted so long ago that nobody has the words any more. */
	notHeld: {
		message: {
			body: "It was deleted too long ago.",
			title: "This message can't be reported any more",
		},
		person: {
			body: "Their account was deleted too long ago.",
			title: "This person can't be reported any more",
		},
		/** After the message's, where they are still there. */
		still: (name: string) => `You can still report ${name}.`,
	},
	reasons: {
		contact_details: "Asked for my contact details, or to talk somewhere else",
		harassment: "Harassment or bullying",
		money: "Asked for money, or tried to sell something",
		outside_role: "Acted outside their role as a Xolacer",
		safety_concern: "I'm worried about their safety",
		sexual_content: "Sexual content",
		something_else: "Something else",
	},
	send: "Send report",
	sent: {
		body: "A person at Xolace will look into it.",
		concern: `Xolace's team has this now, but we can't send anyone to them. If they're in danger, ${EMERGENCY}`,
		title: "Thanks for telling us",
	},
	them: COPY.acts.report,
	title: {
		message: "Why are you reporting this message?",
		person: (name: string) => `Why are you reporting ${name}?`,
	},
	tooMany: {
		body: "Try again in an hour.",
		title: "You've sent a lot of reports",
	},
	what: "What happened?",
} as const;
