import type { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";
import { HOUR_MS, MINUTE_MS } from "@/lib/convex/use-query-now";
import { clockTime, dateAndTime, daysAgo } from "../times";
import { ASKING } from "./copy";

export type Directory = FunctionReturnType<
	typeof api.xolacers.roster.directory
>;
export type Page = NonNullable<
	FunctionReturnType<typeof api.xolacers.roster.profile>
>;
export type Ask = Directory["xolacers"][number]["ask"];
/** What stops them asking anyone at all. */
export interface Stopped {
	max?: number;
	state: NonNullable<Directory["askAnyone"]>["state"];
	until?: number;
}

/** Why they can't ask, and where else they can go from it. */
export interface Refusal {
	body: string;
	title: string;
	way?: Way;
}
/** Where else they can go: Connect, Connect with their requests in sight, or everyone to ask. */
export type Way = keyof typeof ASKING.refused.ways;

/** What the bottom of a Xolacer's page says and does. */
export type Footer =
	| { kind: "ask"; label: string; note?: string }
	| { conversationId?: Page["conversationId"]; kind: "chat"; note?: string }
	/** `spoken`: the same for a screen reader, which says "h" as a letter. */
	| { kind: "sent"; note?: string; spoken?: string; text: string }
	| ({ kind: "refused" } & Refusal)
	| { kind: "self" };

const TEXT = ASKING.refused;

/** A wait is a day at most. */
function whenAgain(until: number, now: number): string {
	const { today, tomorrow } = ASKING.when;
	const sameDay = daysAgo(new Date(until), new Date(now)) === 0;
	return (sameDay ? today : tomorrow)(clockTime(until));
}

export function leftOf(ms: number): { spoken: string; text: string } {
	const { hours, minutes, soon, spoken } = ASKING.left;
	if (ms >= HOUR_MS) {
		const count = Math.floor(ms / HOUR_MS);
		return { spoken: spoken.hours(count), text: hours(count) };
	}
	if (ms >= MINUTE_MS) {
		const count = Math.floor(ms / MINUTE_MS);
		return { spoken: spoken.minutes(count), text: minutes(count) };
	}
	return { spoken: soon, text: soon };
}

/** What stops them asking anyone, for the top of the roster and each Xolacer's page. */
export function stoppedBy({ max = 0, state, until }: Stopped): Refusal {
	switch (state) {
		case "seeker_limit":
			return {
				body: TEXT.seekerLimit.body,
				title: TEXT.seekerLimit.title(max),
				way: "chats",
			};
		case "pending_limit":
			return {
				body: TEXT.pendingLimit.body,
				title: TEXT.pendingLimit.title(max),
				way: "requests",
			};
		case "restricted":
			return {
				body: until
					? TEXT.restricted.body(dateAndTime(until))
					: TEXT.restricted.later,
				title: TEXT.restricted.title,
			};
		default:
			return TEXT.banned;
	}
}

function sentLine(expiresAt: number | undefined, now: number) {
	const { sent } = ASKING.footer;
	if (expiresAt === undefined) {
		return { text: sent };
	}
	const left = leftOf(expiresAt - now);
	return { spoken: `${sent}. ${left.spoken}`, text: `${sent} · ${left.text}` };
}

/** `minor`: known to be under 18. Someone whose age isn't known is asked as they tap. */
export function footerOf(
	page: Page,
	{ minor, now }: { minor: boolean; now: number }
): Footer {
	const { ask, conversation, conversationId, displayName: name } = page;
	const { footer } = ASKING;
	if (!ask) {
		return { kind: "self" };
	}
	if (ask.state === "accepted") {
		return { conversationId, kind: "chat" };
	}
	if (ask.state === "requested") {
		return {
			kind: "sent",
			note: footer.sentNote(name),
			...sentLine(ask.requestExpiresAt, now),
		};
	}
	if (conversation?.status === "resting" && conversationId) {
		// Picking a chat back up is no request, so waiting on others doesn't stop it. Whatever
		// does, their age too, the chat says, and it can still be read.
		return !minor && (ask.state === "can" || ask.state === "pending_limit")
			? { conversationId, kind: "chat", note: footer.resting }
			: { conversationId, kind: "chat" };
	}
	if (minor) {
		return { kind: "refused", ...TEXT.adultsOnly };
	}
	switch (ask.state) {
		case "can":
			return { kind: "ask", label: footer.ask };
		case "expired":
			return {
				kind: "ask",
				label: footer.askAgain,
				note: footer.expired(name),
			};
		case "cooldown":
			return {
				body: TEXT.cooldown.body(name, whenAgain(ask.until ?? now, now)),
				kind: "refused",
				title: TEXT.cooldown.title,
				way: "others",
			};
		case "left":
			return {
				body: TEXT.left.body,
				kind: "refused",
				title: TEXT.left.title(name),
				way: "others",
			};
		case "not_taking":
			return {
				body: TEXT.notTaking.body(name),
				kind: "refused",
				title: TEXT.notTaking.title,
				way: "others",
			};
		default:
			return { kind: "refused", ...stoppedBy({ ...ask, state: ask.state }) };
	}
}

/** A way to Connect closes what they are in the middle of writing under the sheet. */
export const staying = <T extends Refusal>(refusal: T): T =>
	refusal.way === "others" ? refusal : { ...refusal, way: undefined };

/** The same without anything that may have changed since Xolace could last be reached. */
export function offline(footer: Footer): Footer {
	switch (footer.kind) {
		case "ask":
		case "refused":
			return { kind: "ask", label: ASKING.footer.ask };
		case "sent":
			return { kind: "sent", text: ASKING.footer.sent };
		default:
			return footer;
	}
}

/**
 * The one line on a Xolacer's card. What stops them asking anyone is said once, over them all.
 * `spoken`: how a screen reader says it, where that isn't the same.
 */
export function captionOf(
	{ requestExpiresAt, state, until }: Ask,
	now: number
): { spoken?: string; text: string } | undefined {
	switch (state) {
		case "accepted":
		case "expired":
		case "left":
			return { text: ASKING.card[state] };
		case "cooldown":
			return { text: `${ASKING.again} ${whenAgain(until ?? now, now)}` };
		case "requested":
			return sentLine(requestExpiresAt, now);
		default:
			return;
	}
}
