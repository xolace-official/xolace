import type { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";
import { COPY } from "./copy";

type Reads = typeof api.chat.reads;
type Status = FunctionReturnType<Reads["status"]>;
type InboxRow = FunctionReturnType<Reads["inbox"]>[number];
type Thread = FunctionReturnType<Reads["thread"]>;
export type TimelineItem = FunctionReturnType<Reads["items"]>["page"][number];

export interface ChatRow {
	avatarUrl?: string;
	id: string;
	name: string;
	preview: string;
}

export interface TimelineRow {
	id: string;
	/** A card or a timeline event reads as a note, not as something said. */
	kind: "message" | "note";
	mine: boolean;
	text: string;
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
	| { phase: "ready"; canSend: boolean; name: string; rows: TimelineRow[] };

const nameOf = (counterpart: InboxRow["counterpart"]) =>
	counterpart?.nameShown ?? COPY.someone;

function textOf(item: TimelineItem, otherName: string): string {
	if (item.type === "message") {
		return item.parts.map((part) => part.text).join("\n");
	}
	if (item.event?.kind === "accepted") {
		return item.mine ? COPY.event.youAccepted : COPY.event.accepted(otherName);
	}
	return item.fallbackText;
}

function previewOf({ counterpart, lastItem }: InboxRow): string {
	if (!lastItem) {
		return "";
	}
	const text = textOf(lastItem, nameOf(counterpart));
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

/** `items` as the server pages them: newest first. */
export function threadState(
	status: Status | undefined,
	thread: Thread | undefined,
	items: TimelineItem[] | undefined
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
		canSend: thread.composer.state === "can_send",
		name,
		phase: "ready",
		rows: items.map((item) => ({
			id: item.itemId,
			kind: item.type === "message" ? "message" : "note",
			mine: item.mine,
			text: textOf(item, name),
		})),
	};
}
