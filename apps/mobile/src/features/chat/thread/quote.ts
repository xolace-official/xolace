import { nameOf, type Thread } from "../chat-model";
import { COPY } from "../copy";
import { itemText, type ServerItem } from "../item-text";

/** What a reply quotes, as the server says it: null when it can't be shown to them. */
type Quoted = ServerItem["quote"];

/** A quote as the thread shows it. */
export interface Quote {
	/** Where a tap leads. Absent when the original can't be shown. */
	itemId?: ServerItem["itemId"];
	/** What a screen reader says of it. */
	spoken: string;
	text: string;
}

/**
 * What a reply that only this phone has quotes, from the items it knows. The phone keeps no
 * words of the original with the reply, since those can be edited or deleted before it is sent.
 * So for an original that isn't among them there is no text, only that there is one.
 */
export function quotedOf(
	itemId: ServerItem["itemId"],
	known: ServerItem[]
): Quoted {
	const original = known.find((item) => item.itemId === itemId);
	if (!original) {
		return { itemId, mine: false, text: "" };
	}
	return original.removed || original.type !== "message"
		? null
		: { itemId, mine: original.mine, text: itemText(original, "") };
}

/** Whose words it quotes, when it says any. */
function whomIn(quoted: Quoted, otherName: string, me: string) {
	if (quoted?.mine) {
		return me;
	}
	return quoted?.text ? otherName : undefined;
}

export function quoteShown(
	quoted: Quoted,
	otherName: string
): Quote | undefined {
	if (quoted === undefined) {
		return;
	}
	const text = quoted ? quoted.text || COPY.quote.elsewhere : COPY.quote.gone;
	return {
		itemId: quoted?.itemId,
		spoken: COPY.quote.spoken(whomIn(quoted, otherName, COPY.quote.you), text),
		text,
	};
}

/** Over the field while they write a reply. */
export interface ReplyingTo {
	text: string;
	title: string;
}

/** `known` are the lists of items that this phone has. */
export function replyingTo(
	itemId: ServerItem["itemId"] | undefined,
	thread: Thread | null | undefined,
	...known: Array<ServerItem[] | undefined>
): ReplyingTo | undefined {
	if (!(itemId && thread)) {
		return;
	}
	const otherName = nameOf(thread.counterpart);
	const quoted = quotedOf(
		itemId,
		known.flatMap((items) => items ?? [])
	);
	return {
		text: quoteShown(quoted, otherName)?.text ?? "",
		title: COPY.quote.replyingTo(
			whomIn(quoted, otherName, COPY.quote.yourself)
		),
	};
}
