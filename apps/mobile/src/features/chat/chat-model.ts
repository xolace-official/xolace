import type { api } from "@xolace/backend/api";
import { ERROR_CODES } from "@xolace/backend/shared";
import type { FunctionReturnType } from "convex/server";
import { COPY } from "./copy";
import { itemText, type TimelineItem } from "./item-text";
import type { Outgoing } from "./thread/outgoing";
import { restrictedUntil } from "./thread/refusal";
import { type TimelineRow, timelineRows } from "./thread/timeline/rows";

type Reads = typeof api.chat.reads;
type Status = FunctionReturnType<Reads["status"]>;
type InboxRow = FunctionReturnType<Reads["inbox"]>[number];
type Thread = FunctionReturnType<Reads["thread"]>;

export interface ChatRow {
	avatarUrl?: string;
	id: string;
	name: string;
	preview: string;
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

export function chatListState(
	status: Status | undefined,
	inbox: InboxRow[] | undefined
): ChatListState {
	if (status && !status.live) {
		return { phase: "holding" };
	}
	if (!(status && inbox)) {
		return { phase: "loading" };
	}
	return {
		phase: "ready",
		rows: inbox.map((row) => ({
			avatarUrl: row.counterpart?.avatarUrl,
			id: row.conversationId,
			name: nameOf(row.counterpart),
			preview: previewOf(row),
		})),
	};
}

/** A state this build doesn't know is closed too, in the server's words. */
function closedText({
	state,
	text,
	until,
}: NonNullable<Thread>["composer"]): string | undefined {
	if (state === "can_send") {
		return;
	}
	return state === ERROR_CODES.chatRestricted && until
		? restrictedUntil(until)
		: (text ?? COPY.composer.closed);
}

/** `items` as the server pages them: newest first. `outgoing` is what it doesn't have. */
export function threadState(
	status: Status | undefined,
	thread: Thread | undefined,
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
	if (!(status && thread && items)) {
		return { phase: "loading" };
	}
	const name = nameOf(thread.counterpart);
	return {
		avatarUrl: thread.counterpart?.avatarUrl,
		closed: closedText(thread.composer),
		name,
		phase: "ready",
		rows: timelineRows(items, outgoing, name, now, offline),
	};
}
