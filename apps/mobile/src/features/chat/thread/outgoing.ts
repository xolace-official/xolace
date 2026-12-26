import { create } from "zustand";
import { resetWithAccount } from "@/lib/storage/account-device-data";
import type { TimelineItem } from "../item-text";
import { STEP } from "./place";
import type { Refusal } from "./refusal";

/** A message that has left the field and isn't in the server's timeline: on its way, or refused. */
export interface Outgoing {
	clientId: string;
	conversationId: string;
	item: TimelineItem;
	refusal?: Refusal;
}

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
		const place = Math.max(newest?.place ?? 0, before?.item.place ?? 0) + STEP;
		const item = itemOf({ clientId, place, text }, newest);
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

/**
 * Refused, it stays where it was last seen: below `newest`, the last to arrive while it was
 * on its way.
 */
export function markRefused(
	clientId: string,
	refusal: Refusal,
	newest: TimelineItem | undefined
): boolean {
	const here = isStillHere(clientId);
	change((messages) =>
		placedBelow(
			messages.map((message) =>
				message.clientId === clientId ? { ...message, refusal } : message
			),
			clientId,
			newest
		)
	);
	return here;
}

/** The server has it, written at `createdAt`. What left the phone after it stays below it. */
export function markSent(clientId: string, createdAt: number): boolean {
	const here = isStillHere(clientId);
	change((messages) =>
		placedBelow(messages, clientId, { createdAt: 0, place: createdAt }).filter(
			(message) => message.clientId !== clientId
		)
	);
	return here;
}

/** Moves a message below `above`, and those that left after it in its chat below that. */
function placedBelow(
	messages: Outgoing[],
	clientId: string,
	above: Pick<TimelineItem, "createdAt" | "place"> | undefined
): Outgoing[] {
	const start = messages.findIndex((message) => message.clientId === clientId);
	const chat = messages[start]?.conversationId;
	let { createdAt, place } = above ?? { createdAt: 0, place: 0 };
	return messages.map((message, index) => {
		if (index < start || message.conversationId !== chat) {
			return message;
		}
		place = Math.max(message.item.place, place + STEP);
		createdAt = Math.max(message.item.createdAt, createdAt);
		return { ...message, item: { ...message.item, createdAt, place } };
	});
}

const itemOf = (
	{ clientId, place, text }: { clientId: string; place: number; text: string },
	newest: TimelineItem | undefined
): TimelineItem => ({
	clientId,
	// A phone whose clock is slow must not put it on the day before the newest message.
	createdAt: Math.max(Date.now(), newest?.createdAt ?? 0),
	fallbackText: text,
	itemId: clientId as TimelineItem["itemId"],
	mine: true,
	parts: [{ text, type: "text" }],
	place,
	state: "pending",
	type: "message",
});
