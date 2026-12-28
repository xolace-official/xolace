import type { InboxRow } from "../chat-model";
import { COPY } from "../copy";
import { itemText, type ServerItem } from "../item-text";
import type { Unsent } from "../outbox/unsent";
import { type Receipt, receiptOf } from "../receipts";
import { outgoingIn } from "../thread/outgoing";

/** The one line under the name. */
export interface Preview {
	/** When what it says was said. */
	at: number;
	kind:
		| "deleted"
		| "draft"
		/** An event, or something else that nobody wrote. */
		| "event"
		/** Xolace removed it. */
		| "hidden"
		| "message"
		| "notSent"
		| "typing"
		/** Your own, and they don't have it yet. */
		| "waiting";
	/** The ticks on a last message of your own. */
	receipt?: Receipt;
	text: string;
}

/** The last thing said, for the peek: a message on its side of the thread, or an event. */
export interface Said {
	by: "them" | "you" | null;
	/** Of your own that they don't have, as the row says it. */
	fate?: "notSent" | "waiting";
	text: string;
}

export const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

function kindOf(item: ServerItem): Preview["kind"] {
	if (item.blocked) {
		return "notSent";
	}
	if (item.removed) {
		return item.removed;
	}
	if (item.type !== "message") {
		return "event";
	}
	return item.mine && item.ordinal === undefined ? "waiting" : "message";
}

function wordsOf(item: ServerItem, kind: Preview["kind"], name: string) {
	const said = oneLine(itemText(item, name));
	const wrote = kind === "message" || kind === "waiting";
	return item.mine && wrote ? COPY.you(said) : said;
}

function previewOfItem(item: ServerItem, name: string, read: boolean): Preview {
	const kind = kindOf(item);
	return {
		at: item.createdAt,
		kind,
		receipt: receiptOf(item, read),
		text: kind === "notSent" ? COPY.notSent.label : wordsOf(item, kind, name),
	};
}

/**
 * The last thing of theirs that only this phone has, unless something was said since. The chat
 * resting or ending isn't that: one that wasn't sent still shows.
 */
function lastHere(
	{ conversationId, lastItem, lastMessageAt = 0 }: InboxRow,
	outbox: Unsent["outbox"]
) {
	const newest =
		lastItem?.type === "event" ? lastMessageAt : (lastItem?.createdAt ?? 0);
	const here = outgoingIn(outbox, conversationId, newest).filter(
		({ clientId, item }) =>
			clientId !== lastItem?.clientId && item.place > newest
	);
	return (
		here.findLast(({ refusal }) => !refusal) ??
		here.sort((a, b) => a.item.place - b.item.place).at(-1)
	);
}

function previewHere(
	row: InboxRow,
	outbox: Unsent["outbox"]
): Preview | undefined {
	const last = lastHere(row, outbox);
	if (!last) {
		return;
	}
	const { fallbackText, createdAt } = last.item;
	return last.refusal
		? { at: createdAt, kind: "notSent", text: COPY.notSent.label }
		: {
				at: createdAt,
				kind: "waiting",
				text: COPY.you(oneLine(fallbackText)),
			};
}

/**
 * What the row says: they are typing, else your draft, else what this phone has of yours, else the
 * last message. A draft can't be sent once the chat has ended.
 */
export function previewOf(
	row: InboxRow,
	name: string,
	{ drafts, outbox }: Unsent,
	typing: boolean
): Preview {
	const last = previewHere(row, outbox) ??
		(row.lastItem && previewOfItem(row.lastItem, name, row.lastItemRead)) ?? {
			at: row.lastItemAt,
			kind: "event" as const,
			// Only a chat from the old chat has nothing in it: any other begins with an event.
			text: COPY.earlier.gone,
		};
	if (typing) {
		return { at: last.at, kind: "typing", text: COPY.typing };
	}
	const draft =
		row.status === "closed"
			? ""
			: oneLine(drafts.get(row.conversationId)?.own ?? "");
	return draft ? { at: last.at, kind: "draft", text: COPY.draft(draft) } : last;
}

/** Neither a draft nor who is typing: only what was said. */
export function saidIn(
	row: InboxRow,
	name: string,
	{ outbox }: Pick<Unsent, "outbox">
): Said {
	const here = lastHere(row, outbox);
	if (here) {
		return {
			by: "you",
			fate: here.refusal ? "notSent" : "waiting",
			text: here.item.fallbackText,
		};
	}
	const { lastItem } = row;
	if (!lastItem) {
		return { by: null, text: COPY.earlier.gone };
	}
	const side = lastItem.mine ? "you" : "them";
	const kind = kindOf(lastItem);
	return {
		by: lastItem.type === "message" && !lastItem.removed ? side : null,
		fate: kind === "notSent" || kind === "waiting" ? kind : undefined,
		text: itemText(lastItem, name),
	};
}
