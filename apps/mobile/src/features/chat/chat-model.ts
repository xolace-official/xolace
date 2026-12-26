import type { api } from "@xolace/backend/api";
import { ERROR_CODES } from "@xolace/backend/shared";
import type { FunctionReturnType } from "convex/server";
import type { Reach } from "@/lib/connection/connection-model";
import { COPY } from "./copy";
import { itemText, type TimelineItem } from "./item-text";
import type { ReadPoint, Unsent } from "./outbox/unsent";
import { type Receipt, receiptOf } from "./receipts";
import type { Outgoing } from "./thread/outgoing";
import { restrictedUntil } from "./thread/refusal";
import { type TimelineRow, timelineRows } from "./thread/timeline/rows";

type Reads = typeof api.chat.reads;
type Status = FunctionReturnType<Reads["status"]>;
export type InboxRow = FunctionReturnType<Reads["inbox"]>[number];
export type Thread = NonNullable<FunctionReturnType<Reads["thread"]>>;

export interface ChatRow {
	avatarUrl?: string;
	id: string;
	name: string;
	preview: string;
	/** The ticks on a last message of your own. */
	receipt?: Receipt;
	/** The other person is typing, which shows in place of the preview. */
	typing: boolean;
	/** Absent once read. One they marked unread, or that ended unread, has no `count`: a dot. */
	unread?: Unread;
}

export interface Unread {
	count?: string;
	spoken: string;
}

type Waiting =
	| { phase: "loading" }
	/** Chat v1 isn't live yet: the holding screen. */
	| { phase: "holding" };

export type ChatListState = Waiting | { phase: "ready"; rows: ChatRow[] };

export type ThreadState =
	| Waiting
	/** Not a conversation this person can open. */
	| { phase: "gone" }
	| {
			avatarUrl?: string;
			/** Why there is no composer. Absent while they can send. */
			closed?: string;
			name: string;
			phase: "ready";
			/** Oldest first. */
			rows: TimelineRow[];
	  };

const nameOf = (counterpart: InboxRow["counterpart"]) =>
	counterpart?.nameShown ?? COPY.someone;

function previewOf({ counterpart, lastItem }: InboxRow): string {
	if (!lastItem) {
		return "";
	}
	if (lastItem.blocked) {
		return COPY.notSent.label;
	}
	const text = itemText(lastItem, nameOf(counterpart));
	return lastItem.mine && lastItem.type === "message" ? COPY.you(text) : text;
}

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

/** `inbox` is this phone's copy of it until the server answers, with `status` still unknown. */
export function chatListState(
	status: Status | undefined,
	inbox: InboxRow[] | undefined,
	/** The chats where the other person is typing. */
	typing: ReadonlySet<string> = new Set(),
	reads: Unsent["reads"] = new Map()
): ChatListState {
	if (status && !status.live) {
		return { phase: "holding" };
	}
	if (!inbox) {
		return { phase: "loading" };
	}
	return {
		phase: "ready",
		rows: inbox.map((row) => ({
			avatarUrl: row.counterpart?.avatarUrl,
			id: row.conversationId,
			name: nameOf(row.counterpart),
			preview: previewOf(row),
			receipt: row.lastItem
				? receiptOf(row.lastItem, row.lastItemRead)
				: undefined,
			typing: typing.has(row.conversationId),
			unread: unreadOf(row, reads.get(row.conversationId)),
		})),
	};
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

/** A state this build doesn't know is closed too, in the server's words. */
function closedText({
	state,
	text,
	until,
}: Thread["composer"]): string | undefined {
	if (state === "can_send") {
		return;
	}
	return state === ERROR_CODES.chatRestricted && until
		? restrictedUntil(until)
		: (text ?? COPY.composer.closed);
}

/**
 * `items` as the server pages them: newest first. `outgoing` is what it doesn't have. Until it
 * answers, with `status` still unknown, `thread` and `items` are this phone's copy.
 */
export function threadState(
	status: Status | undefined,
	thread: Thread | null | undefined,
	items: TimelineItem[] | undefined,
	outgoing: Outgoing[],
	now: Date,
	offline = false
): ThreadState {
	if (status && !status.live) {
		return { phase: "holding" };
	}
	if (thread === null) {
		return { phase: "gone" };
	}
	if (!(thread && items)) {
		return { phase: "loading" };
	}
	const name = nameOf(thread.counterpart);
	return {
		avatarUrl: thread.counterpart?.avatarUrl,
		closed: closedText(thread.composer),
		name,
		phase: "ready",
		rows: timelineRows({
			items,
			now,
			offline,
			otherName: name,
			outgoing,
			theirReadOrdinal: thread.theirReadOrdinal,
		}),
	};
}
