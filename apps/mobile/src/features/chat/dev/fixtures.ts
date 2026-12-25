import type { Id } from "@xolace/backend/dataModel";
import type { TimelineItem } from "../chat-model";

const CONVERSATION = "conversation" as Id<"chat_conversations">;
const RIVER = { nameShown: "River" };

const item = (
	seq: number,
	fields: Pick<TimelineItem, "fallbackText" | "mine" | "type"> &
		Partial<TimelineItem>
): TimelineItem => ({
	createdAt: seq,
	itemId: `item-${seq}` as Id<"chat_items">,
	parts: [],
	releasedAt: seq,
	seq,
	state: "released",
	...fields,
});

const message = (seq: number, mine: boolean, text: string) =>
	item(seq, {
		fallbackText: text,
		mine,
		parts: [{ text, type: "text" }],
		type: "message",
	});

export const ACCEPTED = item(1, {
	event: { kind: "accepted" },
	fallbackText: "The request was accepted",
	mine: false,
	type: "event",
});

/** Newest first, as the server pages them. */
export const MESSAGES: TimelineItem[] = [
	message(3, false, "Now is good. What's on your mind tonight?"),
	message(2, true, "Hi River, is now okay?"),
	ACCEPTED,
];

const HEADER = {
	conversationId: CONVERSATION,
	counterpart: RIVER,
	kind: "xolacer_chat" as const,
	revision: 3,
	status: "open" as const,
};

export const THREAD = {
	...HEADER,
	composer: { state: "can_send" as const },
};

export const INBOX = [
	{ ...HEADER, lastItem: MESSAGES[0] ?? null, lastItemAt: 3 },
];
