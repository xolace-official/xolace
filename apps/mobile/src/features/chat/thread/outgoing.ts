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

export const deleteRefused = (clientId: string) =>
	change((messages) =>
		messages.filter((message) => message.clientId !== clientId)
	);

/** False once the account it was sent from has left the phone: then nobody is told. */
const isStillHere = (clientId: string) =>
	useOutgoingStore
		.getState()
		.messages.some((message) => message.clientId === clientId);

export function markRefused(clientId: string, refusal: Refusal): boolean {
	const here = isStillHere(clientId);
	change((messages) =>
		messages.map((message) =>
			message.clientId === clientId ? { ...message, refusal } : message
		)
	);
	return here;
}

/** The server has it, as number `seq`. What left the phone after it stays below it. */
export function markSent(clientId: string, seq: number): boolean {
	const here = isStillHere(clientId);
	change((messages) => {
		const at = messages.findIndex((message) => message.clientId === clientId);
		const sent = messages[at];
		if (!sent) {
			return messages;
		}
		let above = seq;
		const later = messages.slice(at + 1).map((message) => {
			if (message.conversationId !== sent.conversationId) {
				return message;
			}
			above = Math.max(message.item.seq, above + STEP);
			return { ...message, item: { ...message.item, seq: above } };
		});
		return [...messages.slice(0, at), ...later];
	});
	return here;
}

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
