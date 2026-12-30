import {
	CHAT_REPORT_REASONS,
	CHAT_REPORT_TEXT_MAX_CHARS,
	type ChatReportReason,
	ERROR_CODES,
	hasVisibleText,
} from "@xolace/backend/shared";
import type { Page } from "../asking/ask-model";
import { ASKING } from "../asking/copy";
import { COPY } from "../copy";
import type { ReportRoute } from "../paths";
import { REPORT } from "./copy";

/** A chat with them, and what a block does to it. */
interface InChat {
	ended: boolean;
	in: "chat";
	/** The one who reports or blocks. */
	role: "seeker" | "xolacer";
}
export type Place = InChat | { in: "page" } | { in: "request" };

/** Who is reported. */
export interface Reported {
	/** Nobody has written in the chat. */
	blank?: boolean;
	/** They have blocked them already. */
	blocked?: boolean;
	/** Their account is deleted. */
	deleted?: boolean;
	isXolacer: boolean;
	name: string;
	/** Where they were met, and what a block there does. */
	place: Place;
	/** What staff will see of them. */
	sees: "chat" | "page" | "person";
	/** The chat was taken from them as they wrote: a block is no longer theirs to make here. */
	taken?: boolean;
}

/** From their page a block ends the chat the two have, so it says what that does. */
export const placeOf = ({ conversation, conversationId }: Page): Place =>
	conversationId
		? { ended: conversation?.status === "closed", in: "chat", role: "seeker" }
		: { in: "page" };

export function blockBody(name: string, place: Place): string {
	switch (place.in) {
		case "chat":
			return COPY.block.body(name, place);
		case "page":
			return REPORT.block.xolacer(name);
		default:
			return REPORT.block.asker(name);
	}
}

/** Only a Xolacer has a role to act outside. */
export const reasonsFor = ({ isXolacer }: Pick<Reported, "isXolacer">) =>
	CHAT_REPORT_REASONS.filter(
		(reason) => isXolacer || reason !== "outside_role"
	).map((id) => ({ id, label: REPORT.reasons[id] }));

/** The title, and what staff will see. `ofMessage`: a message is reported, not the person. */
export function askedOf(
	{ blank, name, sees }: Pick<Reported, "blank" | "name" | "sees">,
	ofMessage: boolean
) {
	return ofMessage
		? { line: REPORT.line.message(name), title: REPORT.title.message }
		: {
				line: REPORT.line[blank ? "person" : sees](name),
				title: REPORT.title.person(name),
			};
}

/** From here on it says how much still fits. */
const NEAR = 100;

/** Counted as the field does, which stops at the limit. */
export const leftOf = (text: string): string | undefined => {
	const left = CHAT_REPORT_TEXT_MAX_CHARS - text.length;
	return left <= NEAR ? REPORT.left(Math.max(0, left)) : undefined;
};

/** One needs their own words. */
export const isComplete = (
	reason: ChatReportReason | undefined,
	text: string
): reason is ChatReportReason =>
	reason !== undefined && (reason !== "something_else" || hasVisibleText(text));

/** Why it can't be sent from here at all. */
export type Refused = "gone" | "not held";

/** What is said in the sheet's place, once what it is about can't be found. */
export function goneFrom({ requestId, xolacerProfileId }: ReportRoute) {
	if (requestId) {
		return COPY.requests.gone;
	}
	return xolacerProfileId ? ASKING.page.gone : { title: COPY.gone.left.title };
}

/** Said where nobody has the words any more. `them`: who can be reported in the message's place. */
export function notHeldOf(
	{ deleted, name }: Pick<Reported, "deleted" | "name">,
	ofMessage: boolean
): { body: string; them?: string; title: string } {
	const { message, person, still } = REPORT.notHeld;
	if (!ofMessage) {
		return person;
	}
	return deleted
		? message
		: { ...message, body: `${message.body} ${still(name)}`, them: name };
}

export const refusedBy = (code: string | undefined): Refused | undefined => {
	switch (code) {
		case ERROR_CODES.chatMessageUnavailable:
		case ERROR_CODES.chatNotReportable:
			return "not held";
		case ERROR_CODES.chatNotFound:
		case ERROR_CODES.chatRequestGone:
			return "gone";
		default:
			return;
	}
};

/** What came of it, kept as it went: the chat no longer says so once they are blocked. */
export interface Sent {
	/** That they are blocked, though this one didn't ask for it. */
	also?: string;
	blocked: boolean;
	concern: boolean;
}

/** `undone`: a try before this one asked for the block, and this one doesn't. */
export const sentOf = ({
	blocked,
	name,
	reason,
	undone,
}: {
	blocked: boolean;
	name: string;
	reason: ChatReportReason | undefined;
	undone: boolean;
}): Sent => ({
	also: blocked && undone ? COPY.composer.blocked(name) : undefined,
	blocked,
	concern: reason === "safety_concern",
});
