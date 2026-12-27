import type { ServerItem, TimelineItem } from "../item-text";
import { inTurn, type Outbox, type UnsentMessage } from "../outbox/queue";
import { STEP } from "./place";
import { quotedOf } from "./quote";
import type { Refusal } from "./refusal";

/** A message that has left the field and isn't in the server's timeline: on its way, or refused. */
export interface Outgoing {
	clientId: string;
	conversationId: string;
	item: TimelineItem;
	refusal?: Refusal;
	/** The blocked message it is an edit of. */
	replaces?: TimelineItem["itemId"];
}

/**
 * This chat's messages in the outbox, as the thread shows them: a refused one at its own place,
 * and those on their way below `newest`, the place of the last item, in turn. `known` are the items
 * that what they quote is read from.
 */
export function outgoingIn(
	outbox: Outbox,
	conversationId: string | undefined,
	newest = 0,
	known: ServerItem[] = []
): Outgoing[] {
	let last = newest;
	return inTurn(outbox)
		.filter((message) => message.conversationId === conversationId)
		.map((message) => {
			const { clientId, refusal } = message;
			if (!refusal) {
				last = Math.max(last, message.place) + STEP;
			}
			const place = refusal ? message.place : last;
			return {
				clientId,
				conversationId: message.conversationId,
				item: { ...itemOf(message, place), quote: quoteIn(message, known) },
				refusal,
				replaces: message.replaces,
			};
		});
}

/** The server gives an edit the quote of the blocked message it replaces. */
const quoteIn = (
	{ quoteOf, replaces }: UnsentMessage,
	known: ServerItem[]
): ServerItem["quote"] =>
	quoteOf
		? quotedOf(quoteOf, known)
		: known.find(({ itemId }) => itemId === replaces)?.quote;

const itemOf = (
	{ clientId, text, writtenAt }: UnsentMessage,
	place: number
): TimelineItem => ({
	clientId,
	// A place is a time by the server's clock: a phone whose clock is slow must not put it on the
	// day before the message above it.
	createdAt: Math.max(writtenAt, Math.floor(place)),
	fallbackText: text,
	itemId: clientId as TimelineItem["itemId"],
	mine: true,
	parts: [{ text, type: "text" }],
	place,
	state: "pending",
	type: "message",
});
