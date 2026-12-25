import { create } from "zustand";
import { resetWithAccount } from "@/lib/storage/account-device-data";
import type { TimelineItem } from "../item-text";
import type { Refusal } from "./refusal";

/** A message that has left the field and isn't in the server's timeline: on its way, or refused. */
export interface Outgoing {
	clientId: string;
	conversationId: string;
	item: TimelineItem;
	refusal?: Refusal;
}

/** The server numbers items in whole steps, so a message it hasn't numbered fits in between. */
const STEP = 1 / 1024;

/**
 * Kept outside the thread, so a refused message is still there when it is opened again. In
 * memory only: the outbox that outlives the app is #1304's.
 */
const useOutgoingStore = create<{ messages: Outgoing[] }>(() => ({
	messages: [],
}));
resetWithAccount(() => useOutgoingStore.setState({ messages: [] }));

const change = (next: (messages: Outgoing[]) => Outgoing[]) =>
	useOutgoingStore.setState(({ messages }) => ({ messages: next(messages) }));

export const useOutgoing = () => useOutgoingStore((state) => state.messages);

export function startSending(
	{
		clientId,
		conversationId,
		text,
	}: { clientId: string; conversationId: string; text: string },
	newest: TimelineItem | undefined
) {
	change((messages) => {
		const before = messages.findLast(
			(message) => message.conversationId === conversationId
		);
		const seq = Math.max(newest?.seq ?? 0, before?.item.seq ?? 0) + STEP;
		const item = itemOf({ clientId, seq, text }, newest);
		return [...messages, { clientId, conversationId, item }];
	});
}

/** Sent, or deleted after a refusal. */
export const dropOutgoing = (clientId: string) =>
	change((messages) =>
		messages.filter((message) => message.clientId !== clientId)
	);

/** Changes nothing when the account has left the phone since. */
export const markRefused = (clientId: string, refusal: Refusal) =>
	change((messages) =>
		messages.map((message) =>
			message.clientId === clientId ? { ...message, refusal } : message
		)
	);

const itemOf = (
	{ clientId, seq, text }: { clientId: string; seq: number; text: string },
	newest: TimelineItem | undefined
): TimelineItem => ({
	clientId,
	// A phone whose clock is slow must not put it on the day before the newest message.
	createdAt: Math.max(Date.now(), newest?.createdAt ?? 0),
	fallbackText: text,
	itemId: clientId as TimelineItem["itemId"],
	mine: true,
	parts: [{ text, type: "text" }],
	seq,
	state: "pending",
	type: "message",
});
