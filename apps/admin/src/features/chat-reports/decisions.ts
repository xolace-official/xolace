import type { api } from "@xolace/backend/api";
import type { FunctionArgs } from "convex/server";
import type { Question } from "@/features/announcements/ask-dialog";
import { formatDate } from "@/features/library/types";
import { type Length, lengthMs } from "./outcomes";
import type { Report } from "./report-model";

export type Action = FunctionArgs<
	typeof api.admin.chatReports.decide
>["action"];

/** Whether a restriction of this length would end after the one that is running. */
export const endsLater = (
	length: Length,
	{ restrictedUntil = 0 }: Report["acts"],
	now: number
) => now + lengthMs(length) > restrictedUntil;

interface Decision {
	act: string;
	/** What staff read before they confirm, without what depends on the report. */
	asks: string;
	isDestructive?: boolean;
	title: (name: string) => string;
	/** Beside the button. */
	what: string;
}

export const DECISIONS: Record<Action, Decision> = {
	ban: {
		act: "Ban from chat",
		asks: "Every chat they have ends, and ended chats can't be opened again, even if you lift the ban. Chat goes from their account, with anything unsent on their phone. The people they talked to see only that the chat ended.",
		isDestructive: true,
		title: (name) => `Ban ${name} from chat?`,
		what: "Takes chat off their account for good, and ends every chat they have.",
	},
	dismiss: {
		act: "Dismiss",
		asks: "It closes with nothing done, and can't be opened again.",
		title: () => "Dismiss this report?",
		what: "Closes this report with nothing done. A message that was already removed stays removed.",
	},
	hide: {
		act: "Hide message",
		asks: 'Both people will see "Removed by Xolace" in its place. It can\'t be put back.',
		isDestructive: true,
		title: () => "Hide this message?",
		what: 'Removes the message for both people. They see "Removed by Xolace". Closes this report as upheld.',
	},
	restrict: {
		act: "Restrict",
		asks: "They'll see until when, and that it's for breaking the rules.",
		title: (name) => `Restrict ${name}?`,
		what: "Stops them sending in every chat for a while. They can still read. Counts as a strike. Closes this report as upheld.",
	},
	uphold: {
		act: "Uphold",
		asks: "It closes as upheld, and nothing else changes.",
		title: () => "Uphold this report?",
		what: "The report is right, and nothing more is needed. Closes this report as upheld.",
	},
	warn: {
		act: "Warn",
		asks: "They'll see a card in this chat saying that something they sent broke the rules. The other person won't see it.",
		title: (name) => `Warn ${name}?`,
		what: "Gives them a private card in this chat. Nothing else changes. Closes this report as upheld.",
	},
};

const BY_HAND: readonly Action[] = ["warn", "restrict", "ban"];
/** Whether the message can be hidden with it. Hiding is a decision of its own too. */
export const canAlsoHide = (action: Action, { message }: Report) =>
	message === "shown" && BY_HAND.includes(action);

/**
 * Whether closing it like this restricts them by itself, as the second upheld in 90 days. Undefined
 * for a decision that never does.
 */
export const restrictsToo = (action: Action, { acts }: Report) =>
	action === "hide" || action === "uphold" || action === "warn"
		? acts.restrictsToo
		: undefined;

const WHY_NOBODY = {
	banned: "They're banned from chat already.",
	deleted: "They deleted their account, so there's nobody to act on.",
	worry:
		"This is about someone who may need help, so there's no warning, restriction or ban here.",
} as const;
const WHY_NO_WARNING = {
	no_chat:
		"This wasn't reported from a chat, so there's nowhere to show a warning.",
	not_theirs:
		"They can't open this chat any more, so a warning wouldn't reach them.",
} as const;

/** For a ban that came from an account they deleted, the only kind that ends by itself. */
function whyBannedAnew({ restrictions }: Report): string {
	const ends = restrictions.flatMap(({ kind, liftedAt, until }) =>
		kind === "ban" && liftedAt === undefined && until !== undefined
			? [until]
			: []
	);
	return ends.length > 0
		? `This ban came from an account they deleted, and it ends on ${formatDate(Math.max(...ends))}. If they've broken the rules again, you can ban them again.`
		: WHY_NOBODY.banned;
}

/** What can close this report, and why some of it isn't there. */
export function offeredOn(report: Report): {
	actions: Action[];
	canBan: boolean;
	why?: string;
} {
	const { acts, message } = report;
	const about: Action = message === "shown" ? "hide" : "uphold";
	if (acts.person !== "here") {
		return {
			actions: [about, "dismiss"],
			canBan: acts.canBanAnew,
			why: acts.canBanAnew ? whyBannedAnew(report) : WHY_NOBODY[acts.person],
		};
	}
	return acts.warning === "can"
		? { actions: [about, "warn", "restrict", "dismiss"], canBan: true }
		: {
				actions: [about, "restrict", "dismiss"],
				canBan: true,
				why: WHY_NO_WARNING[acts.warning],
			};
}

const TOLD = {
	acted: "Whoever reported it is told that we took action, and nothing more.",
	reviewed:
		"Whoever reported it is told that we looked into it, and nothing more.",
	worry: "Whoever reported it is told that we read it, and nothing more.",
} as const;

function toldOf(action: Action, report: Report) {
	const { tells } = report.acts;
	if (tells !== "reviewed") {
		return tells && TOLD[tells];
	}
	const isAct =
		action === "hide" ||
		BY_HAND.includes(action) ||
		restrictsToo(action, report) === true;
	return TOLD[isAct ? "acted" : "reviewed"];
}

/** Their name as the chat has it, kept from turning the words around it. */
const nameIn = ({ about: { name } }: Report) =>
	name ? `\u2068${name}\u2069` : "them";

export function questionOf(action: Action, report: Report): Question {
	const { act, asks, title } = DECISIONS[action];
	return {
		act,
		description: [
			asks,
			action === "ban" && report.acts.leavesRoster && "They leave the roster.",
			restrictsToo(action, report) &&
				"This is the second report upheld about them in 90 days, so they also can't send messages for 7 days. That's a strike.",
			toldOf(action, report),
			"This is logged with your name.",
		]
			.filter(Boolean)
			.join("\n"),
		title: title(nameIn(report)),
	};
}
