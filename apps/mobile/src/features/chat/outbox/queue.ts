import type { Thread } from "../chat-model";
import type { TimelineItem } from "../item-text";
import { STEP } from "../thread/place";
import type { Refusal } from "../thread/refusal";

/** A message that has left the field, until the server has it or the person deletes it. */
export interface UnsentMessage {
	/** How often the server has failed on it, without saying why. */
	attempts: number;
	/** The same on every try, so the server never takes it twice. */
	clientId: string;
	conversationId: Thread["conversationId"];
	kind: Thread["kind"];
	/** What it stays below in the thread (`thread/place.ts`): fixed once it is refused. */
	place: number;
	/** The phone was offline as it left the field. */
	queuedOffline: boolean;
	/** The message it is a reply to. */
	quoteOf?: TimelineItem["itemId"];
	/** Why it won't send by itself. */
	refusal?: Refusal;
	/** The blocked message it is an edit of. */
	replaces?: TimelineItem["itemId"];
	text: string;
	/** Its turn: they send from the lowest. */
	turn: number;
	/**
	 * It was written on a notification, before something that this phone hadn't heard of maybe, so
	 * once it is refused its place goes by when (`settled`).
	 */
	unplaced?: boolean;
	/** By the phone's clock. */
	writtenAt: number;
}

/** By `clientId`. */
export type Outbox = ReadonlyMap<string, UnsentMessage>;

/** How long a message goes on trying to send by itself. */
const DAY_MS = 24 * 60 * 60_000;
/** A clock can be set back a little as the phone comes online. */
const CLOCK_SLIP_MS = 5 * 60_000;

/**
 * Too old to send without asking: what they wrote may no longer be what they want to say. By the
 * phone's own clock, which can be wrong or changed. Set forward, it asks early. Set back, to before
 * the message was written, nobody can tell how old it is, so it asks then too.
 */
const isOld = ({ writtenAt }: UnsentMessage, now: number) =>
	now - writtenAt >= DAY_MS || writtenAt - now > CLOCK_SLIP_MS;

/** When the first of these will be too old, if none is yet. */
export const nextOld = (messages: UnsentMessage[]): number =>
	Math.min(...messages.map(({ writtenAt }) => writtenAt + DAY_MS));

/** In the order they left, or were sent again. */
export const inTurn = (outbox: Outbox): UnsentMessage[] =>
	[...outbox.values()].sort((a, b) => a.turn - b.turn);

const nextTurn = (outbox: Outbox) =>
	Math.max(0, ...[...outbox.values()].map(({ turn }) => turn)) + 1;

/** Those still to send by themselves, in turn. */
export const waitingIn = (outbox: Outbox): UnsentMessage[] =>
	inTurn(outbox).filter(({ refusal }) => !refusal);

/** The next to send in each chat. */
export function firstOfEach(messages: UnsentMessage[]): UnsentMessage[] {
	const firsts = new Map<string, UnsentMessage>();
	for (const message of messages) {
		if (!firsts.has(message.conversationId)) {
			firsts.set(message.conversationId, message);
		}
	}
	return [...firsts.values()];
}

export const added = (
	outbox: Outbox,
	message: Omit<UnsentMessage, "attempts" | "place" | "turn">
): Outbox =>
	new Map(outbox).set(message.clientId, {
		...message,
		attempts: 0,
		place: 0,
		turn: nextTurn(outbox),
	});

const changed = (
	outbox: Outbox,
	clientId: string,
	next: (message: UnsentMessage) => UnsentMessage
): Outbox => {
	const message = outbox.get(clientId);
	return message ? new Map(outbox).set(clientId, next(message)) : outbox;
};

export const failedOnce = (outbox: Outbox, clientId: string): Outbox =>
	changed(outbox, clientId, (message) => ({
		...message,
		attempts: message.attempts + 1,
	}));

/** What it quotes isn't there any more, so it goes as a message of its own. */
export const unquoted = (outbox: Outbox, clientId: string): Outbox =>
	changed(outbox, clientId, ({ quoteOf: _, ...message }) => message);

export function without(outbox: Outbox, clientIds: string[]): Outbox {
	const left = new Map(outbox);
	for (const clientId of clientIds) {
		left.delete(clientId);
	}
	return left.size === outbox.size ? outbox : left;
}

/** The server has it, written at `createdAt`: what left after it stays below. */
export function sent(
	outbox: Outbox,
	clientId: string,
	createdAt: number
): Outbox {
	const chat = outbox.get(clientId)?.conversationId;
	return new Map(
		[...without(outbox, [clientId])].map(([id, message]) => [
			id,
			message.conversationId === chat && !message.refusal
				? { ...message, place: Math.max(message.place, createdAt) }
				: message,
		])
	);
}

/**
 * Those waiting in this chat stay below `newest`, its last item, should they be refused. What is
 * known of the chat then may not say: the phone keeps no copy of an archived one.
 */
export function below(
	outbox: Outbox,
	conversationId: string,
	newest: number
): Outbox {
	const above = waitingIn(outbox).filter(
		(message) =>
			message.conversationId === conversationId && message.place < newest
	);
	return above.length === 0
		? outbox
		: new Map([
				...outbox,
				...above.map(
					(message) =>
						[message.clientId, { ...message, place: newest }] as const
				),
			]);
}

/**
 * It won't send by itself, and stays where it was last seen: below `newest`, the place of the last
 * item the phone knew of in its chat, and below those refused before it.
 */
export const refused = (
	outbox: Outbox,
	clientId: string,
	refusal: Refusal,
	newest: number
): Outbox =>
	changed(outbox, clientId, (message) => {
		const above = [...outbox.values()].filter(
			(other) =>
				other.refusal && other.conversationId === message.conversationId
		);
		return {
			...message,
			place:
				Math.max(newest, message.place, ...above.map(({ place }) => place)) +
				STEP,
			refusal,
		};
	});

export const isUnsettled = ({ refusal, unplaced }: UnsentMessage) =>
	refusal !== undefined && unplaced === true;

/**
 * Gives the refused ones that were written on a notification the place of when they were, by the
 * server's clock (`timeOf`). Those refused after them stay below: each was placed under the last.
 */
export function settled(
	outbox: Outbox,
	timeOf: (writtenAt: number) => number
): Outbox {
	const lowest = new Map<string, number>();
	const next = new Map(outbox);
	for (const message of [...outbox.values()].sort(
		(a, b) => a.place - b.place
	)) {
		const { clientId, conversationId, refusal, unplaced, ...rest } = message;
		if (!refusal) {
			continue;
		}
		const place = Math.max(
			message.place,
			unplaced ? timeOf(message.writtenAt) : 0,
			(lowest.get(conversationId) ?? 0) + STEP
		);
		lowest.set(conversationId, place);
		next.set(clientId, { ...rest, clientId, conversationId, place, refusal });
	}
	return next;
}

/** Those too old by now are refused, but not one the server may have already (`leaving`). */
export function aged(
	outbox: Outbox,
	now: number,
	newestIn: (conversationId: string) => number,
	leaving: (message: UnsentMessage) => boolean
): Outbox {
	return waitingIn(outbox)
		.filter((message) => isOld(message, now) && !leaving(message))
		.reduce(
			(left, { clientId, conversationId }) =>
				refused(
					left,
					clientId,
					{ reason: "expired" },
					newestIn(conversationId)
				),
			outbox
		);
}

/** They asked to send it after all: under the same key, as the newest, for another day. */
export const again = (outbox: Outbox, clientId: string, now: number): Outbox =>
	changed(outbox, clientId, (message) => ({
		...message,
		attempts: 0,
		refusal: undefined,
		turn: nextTurn(outbox),
		writtenAt: now,
	}));
