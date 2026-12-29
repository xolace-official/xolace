import type { api } from "@xolace/backend/api";
import { ERROR_CODES } from "@xolace/backend/shared";
import type { FunctionReturnType } from "convex/server";
import type { Reach } from "@/lib/connection/connection-model";
import type { Stop } from "./acts/acts";
import { COPY } from "./copy";
import type { TimelineItem } from "./item-text";
import type { Can } from "./thread/menu/offers";
import type { Outgoing } from "./thread/outgoing";
import type { Refusal } from "./thread/refusal";
import { type TimelineRow, timelineRows } from "./thread/timeline/rows";
import { dateAndTime } from "./times";

type Reads = typeof api.chat.reads;
export type Status = FunctionReturnType<Reads["status"]>;
export type InboxRow = FunctionReturnType<Reads["inbox"]>[number];
/**
 * `archiving`: they have just archived it, and the server is still to say so. Out of the list
 * already, but still kept on this phone.
 */
export type LiveRow = InboxRow & { archiving?: boolean };
export type Thread = NonNullable<FunctionReturnType<Reads["thread"]>>;

export interface Unread {
	count?: string;
	spoken: string;
}

export type Waiting = { phase: "loading" } | Off;

/** What is in the place of all of chat, whatever they opened. */
export type Off =
	/** Chat v1 isn't live yet: the holding screen. */
	| { phase: "holding" }
	/** Xolace took chat off their account. */
	| {
			/** What they hadn't sent in the chat they had open, if anything. */
			left?: string;
			phase: "banned";
	  };

export function offOf(status: Status | undefined): Off | undefined {
	if (!status || isOn(status)) {
		return;
	}
	return { phase: status.live ? "banned" : "holding" };
}

/** The same, of what a screen has to show. */
export const offIn = (state: Off | { phase: string }): Off | undefined =>
	state.phase === "holding" || state.phase === "banned"
		? (state as Off)
		: undefined;

/** There is chat for them. Undefined until the server says. */
export const isOn = (status: Status | undefined): boolean | undefined =>
	status?.live && !status.banned;

/** What stands where the composer would be. */
export interface Closed {
	/** It rests, so they can ask for it back. */
	canPickUp?: boolean;
	/** For good, so what they were writing can only be copied. */
	ended?: boolean;
	/** Nobody but Xolace writes here. */
	locked?: boolean;
	/** What a screen reader says for `text`, where that is of something only seen. */
	spoken?: string;
	/** Xolace stops them, for now: what a message would be refused for. */
	stops?: Refusal;
	/** Empty where the title says it all. */
	text: string;
	title?: string;
}

export type ThreadState =
	| Waiting
	/** Not a conversation this person can open. */
	| {
			/** It was here until now: what they hadn't sent in it, if anything. */
			left?: string;
			phase: "gone";
	  }
	| {
			avatarUrl?: string;
			/** They can react to what is here, once connected. */
			canReact: boolean;
			/** Why there is no composer. Absent while they can send. */
			closed?: Closed;
			/** Their account is deleted. */
			deleted: boolean;
			name: string;
			/** What Xolace tells everyone. */
			official?: boolean;
			/** What a sentence calls them. */
			otherName: string;
			phase: "ready";
			/** Oldest first. */
			rows: TimelineRow[];
	  };

/** What they can do with a message in the chat on the screen, if one is there. */
export const canIn = (
	ready: Extract<ThreadState, { phase: "ready" }> | undefined
): Can => ({
	react: ready?.canReact === true,
	send: ready !== undefined && ready.closed === undefined,
});

type Header = Pick<InboxRow, "counterpart" | "kind">;

/** What Xolace tells everyone: read by all, answered by nobody, and in no list of their own. */
export const isAnnouncements = ({ kind }: Pick<Header, "kind">) =>
	kind === "announcements";

export const nameOf = (chat: Header) =>
	isAnnouncements(chat)
		? COPY.announcements.name
		: (chat.counterpart?.nameShown ?? COPY.someone);

/** Nobody is on the other side any more. */
export const isDeleted = ({ counterpart }: Pick<Header, "counterpart">) =>
	counterpart?.deleted === true;

/** What a sentence calls them, at its start or `later` in it. */
export const nameIn = (
	chat: Header,
	where: keyof typeof COPY.somebodyGone = "first"
) => (isDeleted(chat) ? COPY.somebodyGone[where] : nameOf(chat));

/**
 * What a chat says under the name while Xolace can't be reached. It says "network" only when
 * that is the phone's.
 */
export const connectionText = (reach: Reach): string | undefined =>
	({
		cant_reach: COPY.connecting,
		offline: COPY.waitingForNetwork,
		reachable: undefined,
	})[reach];

/** The most the server counts one chat to: this many, or more. */
const MANY_UNREAD = 100;

/** Undefined for none. */
export function countOf(unread: number): Unread | undefined {
	if (unread >= MANY_UNREAD) {
		return COPY.unread.many;
	}
	return unread > 0
		? { count: String(unread), spoken: COPY.unread.count(unread) }
		: undefined;
}

/**
 * The item a reader of these has read through: the last of the others' to be released, which
 * need not be the last written. With none of theirs, the last released.
 */
export function readThrough(
	items: TimelineItem[]
): TimelineItem["itemId"] | undefined {
	const released = items.filter((item) => item.ordinal !== undefined);
	const theirs = released.filter((item) => !item.mine);
	const [last] = (theirs.length > 0 ? theirs : released).sort(
		(a, b) => (b.ordinal ?? 0) - (a.ordinal ?? 0)
	);
	return last?.itemId;
}

const ENDED = { ended: true, ...COPY.composer.ended };

/**
 * A state this build doesn't know is closed too, in the server's words. `refused`: why the chat
 * can't be picked back up yet. A block looks like any other end.
 */
export function closedOf(
	{ state, text, until }: Thread["composer"],
	refused?: string
): Closed | undefined {
	switch (state) {
		case "can_send":
			return;
		case ERROR_CODES.chatResting:
			return {
				canPickUp: true,
				...(refused === undefined
					? COPY.composer.resting
					: { text: refused, title: COPY.composer.notYet }),
			};
		case ERROR_CODES.chatEnded:
		case ERROR_CODES.chatBlocked:
			return ENDED;
		case ERROR_CODES.chatLocked:
			return { ...COPY.composer.locked, stops: { reason: state } };
		case ERROR_CODES.chatRestricted: {
			const { title, ...words } = COPY.composer.restricted;
			return {
				...words,
				stops: { reason: state, until },
				title: title(until ? dateAndTime(until) : undefined),
			};
		}
		default:
			return { text: text ?? COPY.composer.closed };
	}
}

/**
 * The same of a whole chat: only the one who blocked the other is told of a block. An end is for
 * good, so it comes before whatever Xolace stops them with, which the server says first.
 */
export function closedIn(thread: Thread, refused?: string): Closed | undefined {
	if (isAnnouncements(thread)) {
		const { closed, closedReacts } = COPY.announcements;
		return { locked: true, text: thread.canReact ? closedReacts : closed };
	}
	if (thread.youBlocked) {
		return { ...ENDED, title: COPY.composer.blocked(nameIn(thread, "later")) };
	}
	return thread.status === "closed"
		? ENDED
		: closedOf(thread.composer, refused);
}

/** The same chat, as it was before what stopped them, if that has run out by `now`. */
export const withoutOver = (thread: Thread, now: number): Thread =>
	thread.composer.state === ERROR_CODES.chatRestricted &&
	(thread.composer.until ?? now + 1) <= now
		? {
				...thread,
				composer: {
					state:
						thread.status === "resting" ? ERROR_CODES.chatResting : "can_send",
				},
			}
		: thread;

/** Either person can block the other, wherever the chat stands, and once, while they are there. */
export const canBlockIn = (thread: Thread) =>
	thread.kind === "xolacer_chat" && !(thread.youBlocked || isDeleted(thread));

/** What the Xolacer can do to it for both. Nothing of a chat that this phone kept before it knew. */
export function stopsIn(thread: Thread): Stop[] {
	if (thread.role !== "xolacer" || closedIn(thread)?.ended) {
		return [];
	}
	return thread.status === "open" ? ["rest", "end"] : ["end"];
}

/**
 * `items` as the server pages them: newest first. `outgoing` is what it doesn't have. Until it
 * answers, with `status` still unknown, `thread` and `items` are this phone's copy.
 * `earlier`: said above the oldest of them. `empty`: nobody has written in it. `hasNewer`: there are newer messages than these.
 */
export function threadState(
	status: Status | undefined,
	thread: Thread | null | undefined,
	items: TimelineItem[] | undefined,
	outgoing: Outgoing[],
	now: Date,
	{
		earlier,
		empty = false,
		hasNewer = false,
		left,
		offline = false,
		refused,
	}: {
		earlier?: string;
		empty?: boolean;
		hasNewer?: boolean;
		left?: string;
		offline?: boolean;
		refused?: string;
	} = {}
): ThreadState {
	const off = offOf(status);
	const unsent = left !== undefined && { left };
	if (off) {
		return off.phase === "banned" ? { ...off, ...unsent } : off;
	}
	if (thread === null) {
		return { phase: "gone", ...unsent };
	}
	if (!(thread && items)) {
		return { phase: "loading" };
	}
	const otherName = nameIn(thread);
	const official = isAnnouncements(thread);
	const why = closedIn(thread, refused);
	// "You can still read it": not where there is nothing to read.
	const closed = why?.ended && empty ? { ...why, text: "" } : why;
	return {
		avatarUrl: thread.counterpart?.avatarUrl,
		canReact: official ? thread.canReact === true : closed === undefined,
		closed,
		deleted: isDeleted(thread),
		name: nameOf(thread),
		official,
		otherName,
		phase: "ready",
		rows: timelineRows({
			announcements: official,
			closed,
			earlier: official && empty ? COPY.announcements.none : earlier,
			hasNewer,
			items,
			now,
			offline,
			otherName,
			outgoing,
			theirReadOrdinal: thread.theirReadOrdinal,
		}),
	};
}

/** `mute` stays on the row once it has run out, so the phone's clock decides. */
export const isMuted = ({ mute }: Pick<InboxRow, "mute">, now: Date) =>
	mute !== undefined &&
	(mute.until ?? Number.POSITIVE_INFINITY) > now.getTime();
