import {
	countOf,
	type InboxRow,
	isAnnouncements,
	isDeleted,
	isMuted,
	type LiveRow,
	nameIn,
	nameOf,
	offOf,
	type Status,
	type Unread,
	type Waiting,
} from "../chat-model";
import { COPY } from "../copy";
import { itemText } from "../item-text";
import type { ReadPoint, Unsent } from "../outbox/unsent";
import { clockTime, daysAgo } from "../times";
import { oneLine, type Preview, previewOf, type Said, saidIn } from "./preview";

export interface ChatRow {
	archived: boolean;
	avatarUrl?: string;
	/** The other person's account is. */
	deleted: boolean;
	ended: boolean;
	id: InboxRow["conversationId"];
	muted: boolean;
	name: string;
	preview: Preview;
	/** What marking it read from its row reads it through. Absent once read. */
	readThrough?: InboxRow["readThrough"];
	/** The last thing said, whole, for the peek. */
	said: Said;
	/** "Resting", "Ended". Absent while it is open. */
	status?: string;
	time: string;
	/** Absent once read. One they marked unread, or that ended unread, has no `count`: a dot. */
	unread?: Unread;
}

/** What Xolace told everyone last. It is no chat: it can't be muted, archived or marked unread. */
export interface XolaceRow
	extends Pick<ChatRow, "id" | "readThrough" | "time" | "unread"> {
	text: string;
	title?: string;
}

/** The one-time intro, which comes before the list. */
export interface IntroShown {
	/** They had chats on the old chat, whose messages aren't here. */
	hadOldChats: boolean;
	phase: "intro";
}

export type ChatListState =
	| Waiting
	| IntroShown
	| {
			phase: "ready";
			rows: ChatRow[];
			/** Once something was announced. */
			xolace?: XolaceRow;
	  };

/** Which chats the list shows. */
export type Filter = "all" | "requests" | "unread";

export interface ChatListInput {
	/** `inbox` is the archived chats, in the server's order: the last archived first. */
	archived?: boolean;
	/** This phone's copy of it until the server answers, with `status` still unknown. */
	inbox: LiveRow[] | undefined;
	/** What of the intro is in the list's place: it, or the wait to hear whether they saw it. */
	intro?: IntroShown | { phase: "loading" };
	now: Date;
	status: Status | undefined;
	/** The chats where the other person is typing. */
	typing?: ReadonlySet<string>;
	/** What only this phone has. */
	unsent?: Unsent;
}

const NOBODY: ReadonlySet<string> = new Set();
const NOTHING: Unsent = {
	drafts: new Map(),
	outbox: new Map(),
	reads: new Map(),
};

/** `read` is how far they have read on this phone, where the server hasn't been told yet. */
function unreadOf(
	{ markedUnread, readThrough, unread }: InboxRow,
	read: ReadPoint | undefined
): Unread | undefined {
	if (read && readThrough && read.ordinal >= readThrough.ordinal) {
		return;
	}
	return (
		countOf(unread) ??
		(markedUnread ? { spoken: COPY.unread.marked } : undefined)
	);
}

const WEEK = 7;

/** The time today, the day this week, and the date before that. */
function whenOf(at: number, now: Date): string {
	const time = new Date(at);
	const ago = daysAgo(time, now);
	if (ago <= 0) {
		return clockTime(at);
	}
	if (ago === 1) {
		return COPY.day.yesterday;
	}
	return ago < WEEK
		? time.toLocaleDateString(undefined, { weekday: "long" })
		: time.toLocaleDateString(undefined, {
				day: "numeric",
				month: "numeric",
				year: "2-digit",
			});
}

const STATUS: Partial<Record<InboxRow["status"], string>> = {
	closed: COPY.status.ended,
	resting: COPY.status.resting,
};

function xolaceRowOf(
	row: InboxRow,
	now: Date,
	reads: Unsent["reads"]
): XolaceRow {
	const { conversationId: id, lastItem, lastItemAt, readThrough } = row;
	return {
		id,
		readThrough,
		text: lastItem ? oneLine(itemText(lastItem, COPY.announcements.name)) : "",
		time: whenOf(lastItemAt, now),
		title: lastItem?.title,
		unread: unreadOf(row, reads.get(id)),
	};
}

export function chatListState({
	archived = false,
	inbox,
	intro,
	now,
	status,
	typing = NOBODY,
	unsent = NOTHING,
}: ChatListInput): ChatListState {
	const off = offOf(status);
	if (off) {
		return off;
	}
	if (intro) {
		return intro;
	}
	if (!inbox) {
		return { phase: "loading" };
	}
	const xolace = inbox.find(isAnnouncements);
	const listed = inbox.filter(
		(row) => !(row.archiving || isAnnouncements(row))
	);
	const rows = listed.map((row) => {
		const id = row.conversationId;
		const otherName = nameIn(row);
		const preview = previewOf(row, otherName, unsent, typing.has(id));
		return {
			// The server sorts by when each chat's last message was let through. One of their own that
			// is still on its way brings its chat up too: they just sent it.
			at: Math.max(row.lastItemAt, preview.at),
			row: {
				archived,
				avatarUrl: row.counterpart?.avatarUrl,
				deleted: isDeleted(row),
				ended: row.status === "closed",
				id,
				muted: isMuted(row, now),
				name: nameOf(row),
				preview,
				readThrough: row.readThrough,
				said: saidIn(row, otherName, unsent),
				status: STATUS[row.status],
				time: whenOf(preview.at, now),
				unread: unreadOf(row, unsent.reads.get(id)),
			},
		};
	});
	if (!archived) {
		rows.sort((a, b) => b.at - a.at);
	}
	return {
		phase: "ready",
		rows: rows.map(({ row }) => row),
		xolace: xolace && xolaceRowOf(xolace, now, unsent.reads),
	};
}

/** For search: "Zoë" is found by "zoe", and by "ZOË". */
const plain = (text: string) =>
	text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

/**
 * A search looks through every chat, by the name shown, whatever the filter. The requests aren't
 * chats: the list draws them by themselves.
 */
export function listShown(
	rows: ChatRow[],
	filter: Filter,
	query: string
): ChatRow[] {
	const wanted = plain(query);
	if (wanted) {
		return rows.filter(({ name }) => plain(name).includes(wanted));
	}
	if (filter === "requests") {
		return [];
	}
	return filter === "unread" ? rows.filter(({ unread }) => unread) : rows;
}

/** Where the row for what Xolace tells everyone is: pinned over the chats, or found by its name. */
export function xolaceShown(
	row: XolaceRow | undefined,
	filter: Filter,
	query: string
): XolaceRow | undefined {
	const wanted = plain(query);
	const shows = wanted
		? plain(COPY.announcements.name).includes(wanted)
		: filter === "all" || (filter === "unread" && row?.unread);
	return shows ? row : undefined;
}

/**
 * The unread chats after the last one on screen, for the pill. A muted one doesn't ask.
 * `onScreen`: the ids of those on screen, from when that last changed. Chats move up past them,
 * and one of them can move to the top, so the last is whichever is furthest down now.
 * `covered`: how many rows a bar hides at the bottom. None once the list ends on screen.
 */
export function belowFold(rows: ChatRow[], onScreen: string[], covered = 0) {
	const last = rows.findLastIndex(({ id }) => onScreen.includes(id));
	const known = last >= 0;
	const lastSeen = last === rows.length - 1 ? last : last - covered;
	const asks = (row: ChatRow, index: number) =>
		known && index > lastSeen && row.unread !== undefined && !row.muted;
	return { count: rows.filter(asks).length, first: rows.findIndex(asks) };
}

export function spokenXolace({ text, time, title, unread }: XolaceRow) {
	const { unread: howMany, verified } = COPY.announcements;
	const name = unread?.count
		? `${verified}, ${howMany(unread.count)}`
		: verified;
	return [name, title, text, time].filter(Boolean).join(". ");
}

/** What a screen reader says of a row: all that it shows. */
export const spokenRow = (
	{ muted, name, preview, status, time, unread }: ChatRow,
	connecting = false
): string =>
	[
		name,
		status,
		muted && COPY.muted,
		unread?.spoken,
		preview.text,
		preview.kind === "waiting" &&
			COPY.onItsWay[connecting ? "waiting" : "sending"],
		preview.receipt && COPY.receipt[preview.receipt],
		time,
	]
		.filter(Boolean)
		.join(". ");
