import {
	countOf,
	type InboxRow,
	nameOf,
	type Status,
	type Unread,
	type Waiting,
} from "../chat-model";
import { COPY } from "../copy";
import { itemText, type ServerItem } from "../item-text";
import type { ReadPoint, Unsent } from "../outbox/unsent";
import { type Receipt, receiptOf } from "../receipts";
import { outgoingIn } from "../thread/outgoing";
import { clockTime, daysAgo } from "../times";

/** The one line under the name. */
export interface Preview {
	/** When what it says was said. */
	at: number;
	kind:
		| "deleted"
		| "draft"
		/** An event, or something else that nobody wrote. */
		| "event"
		/** Xolace removed it. */
		| "hidden"
		| "message"
		| "notSent"
		| "typing"
		/** Your own, and they don't have it yet. */
		| "waiting";
	/** The ticks on a last message of your own. */
	receipt?: Receipt;
	text: string;
}

export interface ChatRow {
	avatarUrl?: string;
	ended: boolean;
	id: string;
	muted: boolean;
	name: string;
	preview: Preview;
	/** "Resting", "Ended". Absent while it is open. */
	status?: string;
	time: string;
	/** Absent once read. One they marked unread, or that ended unread, has no `count`: a dot. */
	unread?: Unread;
}

export type ChatListState = Waiting | { phase: "ready"; rows: ChatRow[] };

/** Which chats the list shows. */
export type Filter = "all" | "unread";

export interface ChatListInput {
	/** This phone's copy of it until the server answers, with `status` still unknown. */
	inbox: InboxRow[] | undefined;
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

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

function kindOf(item: ServerItem): Preview["kind"] {
	if (item.blocked) {
		return "notSent";
	}
	if (item.removed) {
		return item.removed;
	}
	if (item.type !== "message") {
		return "event";
	}
	return item.mine && item.ordinal === undefined ? "waiting" : "message";
}

function wordsOf(item: ServerItem, kind: Preview["kind"], name: string) {
	const said = oneLine(itemText(item, name));
	const wrote = kind === "message" || kind === "waiting";
	return item.mine && wrote ? COPY.you(said) : said;
}

function previewOfItem(item: ServerItem, name: string, read: boolean): Preview {
	const kind = kindOf(item);
	return {
		at: item.createdAt,
		kind,
		receipt: receiptOf(item, read),
		text: kind === "notSent" ? COPY.notSent.label : wordsOf(item, kind, name),
	};
}

/** The last thing of theirs that only this phone has, unless the chat has moved on since. */
function previewHere(
	{ conversationId, lastItem }: InboxRow,
	outbox: Unsent["outbox"]
): Preview | undefined {
	const newest = lastItem?.createdAt ?? 0;
	const here = outgoingIn(outbox, conversationId, newest).filter(
		({ clientId, item }) =>
			clientId !== lastItem?.clientId && item.place > newest
	);
	const last =
		here.findLast(({ refusal }) => !refusal) ??
		here.sort((a, b) => a.item.place - b.item.place).at(-1);
	if (!last) {
		return;
	}
	const { fallbackText, createdAt } = last.item;
	return last.refusal
		? { at: createdAt, kind: "notSent", text: COPY.notSent.label }
		: {
				at: createdAt,
				kind: "waiting",
				text: COPY.you(oneLine(fallbackText)),
			};
}

function previewOf(
	row: InboxRow,
	name: string,
	{ drafts, outbox }: Unsent,
	typing: boolean
): Preview {
	const last = previewHere(row, outbox) ??
		(row.lastItem && previewOfItem(row.lastItem, name, row.lastItemRead)) ?? {
			at: row.lastItemAt,
			kind: "event" as const,
			text: "",
		};
	if (typing) {
		return { at: last.at, kind: "typing", text: COPY.typing };
	}
	const draft = oneLine(drafts.get(row.conversationId)?.own ?? "");
	return draft ? { at: last.at, kind: "draft", text: COPY.draft(draft) } : last;
}

/** `read` is how far they have read on this phone, where the server hasn't been told yet. */
function unreadOf(
	{ lastItem, markedUnread, unread }: InboxRow,
	read: ReadPoint | undefined
): Unread | undefined {
	if (read && lastItem?.ordinal && read.ordinal >= lastItem.ordinal) {
		return;
	}
	return (
		countOf(unread) ??
		(markedUnread ? { spoken: COPY.unread.marked } : undefined)
	);
}

/** `mute` stays on the row once it has run out, so the phone's clock decides. */
const isMuted = ({ mute }: InboxRow, now: Date) =>
	mute !== undefined &&
	(mute.until ?? Number.POSITIVE_INFINITY) > now.getTime();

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

export function chatListState({
	inbox,
	now,
	status,
	typing = NOBODY,
	unsent = NOTHING,
}: ChatListInput): ChatListState {
	if (status && !status.live) {
		return { phase: "holding" };
	}
	if (!inbox) {
		return { phase: "loading" };
	}
	const rows = inbox.map((row) => {
		const id = row.conversationId;
		const name = nameOf(row.counterpart);
		const preview = previewOf(row, name, unsent, typing.has(id));
		return {
			// The server sorts by when each chat's last message was let through. One of their own that
			// is still on its way brings its chat up too: they just sent it.
			at: Math.max(row.lastItemAt, preview.at),
			row: {
				avatarUrl: row.counterpart?.avatarUrl,
				ended: row.status === "closed",
				id,
				muted: isMuted(row, now),
				name,
				preview,
				status: STATUS[row.status],
				time: whenOf(preview.at, now),
				unread: unreadOf(row, unsent.reads.get(id)),
			},
		};
	});
	return {
		phase: "ready",
		rows: rows.sort((a, b) => b.at - a.at).map(({ row }) => row),
	};
}

/** For search: "Zoë" is found by "zoe", and by "ZOË". */
const plain = (text: string) =>
	text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

/** A search looks through every chat, by the name shown, whatever the filter. */
export function listShown(
	rows: ChatRow[],
	filter: Filter,
	query: string
): ChatRow[] {
	const wanted = plain(query);
	if (wanted) {
		return rows.filter(({ name }) => plain(name).includes(wanted));
	}
	return filter === "unread" ? rows.filter(({ unread }) => unread) : rows;
}

/**
 * The unread chats after the last one on screen, for the pill. A muted one doesn't ask.
 * `covered`: how many rows a bar hides at the bottom. None once the list ends on screen.
 */
export function belowFold(rows: ChatRow[], lastOnScreen: number, covered = 0) {
	const ended = lastOnScreen >= rows.length - 1;
	const lastSeen = ended ? lastOnScreen : lastOnScreen - covered;
	const asks = (row: ChatRow, index: number) =>
		index > lastSeen && row.unread !== undefined && !row.muted;
	return { count: rows.filter(asks).length, first: rows.findIndex(asks) };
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
