// PROTOTYPE (throwaway, wayfinder "Connect screen and chat list", #1275). Never merge to dev.
// The fake inbox every variant draws: Xolacer chats in every state, a request in each
// direction, announcements, and the preview line for each kind of last timeline item.

/** My role in this one chat. A Xolacer is also a camper, so they can be the seeker elsewhere. */
export type Role = "seeker" | "xolacer";

/**
 * `requested`: I asked, they haven't answered. `incoming`: someone asked me (I'm the Xolacer).
 * Neither has a timeline yet (ADR 0015). `declined` and `expired` are what a request became.
 */
export type Status =
	| "requested"
	| "incoming"
	| "open"
	| "resting"
	| "ended"
	| "declined"
	| "expired";

/** The newest timeline item, as the row previews it. Cards and timeline events never count as unread. */
export type Last =
	| { kind: "text"; mine: boolean; text: string; read?: boolean }
	| { kind: "emoji"; mine: boolean; text: string }
	| { kind: "deleted"; mine: boolean }
	| { kind: "removed" }
	| { kind: "notSent"; text: string }
	| { kind: "reaction"; mine: boolean; emoji: string; to: string }
	| { kind: "event"; text: string }
	| { kind: "card"; text: string }
	| { kind: "none" };

export type Mute = null | "1h" | "8h" | "1w" | "on";

export interface ProtoChat {
	archived: boolean;
	at: number;
	draft?: string;
	id: string;
	last: Last;
	muted: Mute;
	/** A Xolacer sees the seeker's camper tag; a seeker sees the Xolacer's name. */
	name: string;
	photo?: string;
	present?: boolean;
	/** Only on `incoming`: what the request card shows. */
	request?: { from: string; origin: string; expiresIn: string; asks: number };
	role: Role;
	status: Status;
	typing?: boolean;
	unread: number;
}

export interface ProtoAnnouncement {
	at: number;
	id: string;
	text: string;
	title: string;
}

export interface Preview {
	/** SF Symbol drawn before the text, for states a glyph says faster. */
	icon?: string;
	/** Dimmed and italic: things that aren't someone's words (deleted, removed, events). */
	quiet?: boolean;
	text: string;
	/** Red: a message of mine that wasn't sent. */
	warn?: boolean;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const quote = (t: string) => `“${t.length > 28 ? `${t.slice(0, 28)}…` : t}”`;

/** What a row's second line says. `you` prefixes my own words ("You: …"), Signal/WhatsApp style. */
export function previewOf(c: ProtoChat, opts: { you: boolean }): Preview {
	if (c.typing) {
		return { text: "typing…" };
	}
	if (c.draft) {
		return { icon: "pencil", text: `Draft: ${c.draft}` };
	}
	if (c.status === "incoming") {
		return { text: `Wants to talk · ${c.request?.origin ?? ""}` };
	}
	if (c.status === "requested") {
		return {
			quiet: true,
			text: `Request sent. ${c.name} will reply when they can.`,
		};
	}
	if (c.status === "declined") {
		return { quiet: true, text: `${c.name} couldn't take this one on` };
	}
	if (c.status === "expired") {
		return { quiet: true, text: "This request quietly expired" };
	}
	const l = c.last;
	const mine = (t: string) => (opts.you ? `You: ${t}` : t);
	switch (l.kind) {
		case "text":
			return { text: l.mine ? mine(l.text) : l.text };
		case "emoji":
			return { text: l.mine ? mine(l.text) : l.text };
		case "deleted":
			return {
				icon: "nosign",
				quiet: true,
				text: l.mine ? "You deleted a message" : "This message was deleted",
			};
		case "removed":
			return { icon: "eye.slash", quiet: true, text: "Removed by Xolace" };
		case "notSent":
			return { icon: "exclamationmark.circle", text: "Not sent", warn: true };
		case "reaction":
			return {
				text: l.mine
					? `You reacted ${l.emoji} to ${quote(l.to)}`
					: `Reacted ${l.emoji} to ${quote(l.to)}`,
			};
		case "event":
		case "card":
			return { quiet: true, text: l.text };
		default:
			return { quiet: true, text: "Say hello" };
	}
}

/** iMessage's stamps: a time today, "Yesterday", a weekday this week, then a date. */
export function whenOf(at: number, now: number): string {
	const d = new Date(at);
	const startToday = new Date(now).setHours(0, 0, 0, 0);
	if (at >= startToday) {
		return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
	}
	if (at >= startToday - DAY) {
		return "Yesterday";
	}
	if (at >= startToday - 6 * DAY) {
		return d.toLocaleDateString([], { weekday: "long" });
	}
	return d.toLocaleDateString([], {
		day: "numeric",
		month: "numeric",
		year: "2-digit",
	});
}

export const muteLabel: Record<Exclude<Mute, null>, string> = {
	"1h": "For 1 hour",
	"1w": "For 1 week",
	"8h": "For 8 hours",
	on: "Until I turn it back on",
};

/** Muted chats still count unread (v1 feature cut), but their badge goes grey. */
export const isQuietUnread = (c: ProtoChat) => c.muted !== null && c.unread > 0;

export const canArchive = (c: ProtoChat) => c.status !== "incoming";

/** Resting rows say so: nobody can send until one of them picks it back up. */
export const statusWord = (c: ProtoChat): string | null => {
	switch (c.status) {
		case "resting":
			return "Resting";
		case "ended":
			return "Ended";
		case "requested":
			return "Waiting";
		case "incoming":
			return "New request";
		default:
			return null;
	}
};

export const isRequest = (c: ProtoChat) => c.status === "incoming";

export function sortChats(chats: readonly ProtoChat[]): ProtoChat[] {
	return [...chats].sort((a, b) => b.at - a.at);
}

export const TIME = { DAY, HOUR, MINUTE };
