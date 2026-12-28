import {
	CHAT_REPORT_REASONS,
	CHAT_REPORT_TEXT_MAX_CHARS,
	type ChatReportReason,
	hasVisibleText,
} from "@xolace/backend/shared";
import { COPY } from "../copy";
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
	isXolacer: boolean;
	name: string;
	/** Where they were met, and what a block there does. */
	place: Place;
	/** What staff will see of them. */
	sees: "chat" | "page" | "person";
}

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
