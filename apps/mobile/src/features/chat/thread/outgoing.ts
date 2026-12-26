import type { TimelineItem } from "../item-text";
import { inTurn, type Outbox, type UnsentMessage } from "../outbox/queue";
import { STEP } from "./place";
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
 * and those on their way below `newest`, in turn.
 */
export function outgoingIn(
	outbox: Outbox,
	conversationId: string | undefined,
	newest: TimelineItem | undefined
): Outgoing[] {
	let last = newest?.place ?? 0;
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
				item: itemOf(message, place),
				refusal,
				replaces: message.replaces,
			};
		});
}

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
