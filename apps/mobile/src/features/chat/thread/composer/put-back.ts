import type { BlockedMessage } from "./blocked-edit";
import { type Change, CLEAR_TAKES_MS } from "./change";

/** A blocked message put back in the field to edit, ahead of what was `typed` there. */
export interface PutBack {
	at: number;
	/** The field's text until then. */
	held: string;
	itemId: BlockedMessage["itemId"] | null;
	/** The message's words as they are now. */
	own: string;
	/** What else the field holds now, on the lines below. Null once nothing sets it apart. */
	rest: string | null;
	/** By message, the changed words of those that made way for another. */
	reworded: Record<string, string>;
	typed: string;
	whole: string;
}

export const NOTHING_PUT: PutBack = {
	at: 0,
	held: "",
	itemId: null,
	own: "",
	rest: null,
	reworded: {},
	typed: "",
	whole: "",
};

/**
 * Puts a message ahead of what the field `held`. One already being edited makes way: a send
 * replaces one blocked message, so the field never holds the words of two.
 */
export function putAhead(
	before: PutBack,
	{ itemId, text }: BlockedMessage,
	held: string,
	at: number
): PutBack {
	"worklet";
	const reworded = { ...before.reworded };
	let rest = held;
	if (before.itemId === itemId) {
		// Put back again after the field was emptied: what is there now was typed since.
		reworded[itemId] = "";
	} else if (before.itemId) {
		reworded[before.itemId] = before.own;
		rest = before.rest ?? "";
	}
	const own = reworded[itemId] || text;
	const typed = rest.trim() === "" ? "" : rest;
	return {
		at,
		held,
		itemId,
		own,
		rest: typed === "" ? null : typed,
		reworded,
		typed,
		whole: typed === "" ? own : `${own}\n${typed}`,
	};
}

/**
 * Follows the field's text, a change at a time, to tell the message's words from what else is
 * typed: a change to one leaves the other as it was, and both can have changed by the end. When one
 * change took in both, such as a paste over the whole field, the message keeps as many lines as it
 * had, so nothing typed is put away with it.
 */
export function followed(put: PutBack, text: string): PutBack {
	"worklet";
	const { itemId, own, rest } = put;
	if (!itemId) {
		return put;
	}
	if (rest !== null && text.startsWith(`${own}\n`)) {
		return { ...put, rest: text.slice(own.length + 1) };
	}
	if (rest !== null && text.endsWith(`\n${rest}`)) {
		return { ...put, own: text.slice(0, -rest.length - 1) };
	}
	const lines = text.split("\n");
	const ownLines = own.split("\n").length;
	if (rest !== null && lines.length > ownLines) {
		return {
			...put,
			own: lines.slice(0, ownLines).join("\n"),
			rest: lines.slice(ownLines).join("\n"),
		};
	}
	return { ...put, own: text, rest: null };
}

/**
 * Whether a text is the new one with a piece cut out, and not the old one with a key's change. "H"
 * can be either, for "Hi" put in an empty field: a delete, as a key would have to match by chance.
 */
function isDeletion({ held, whole }: PutBack, text: string): boolean {
	"worklet";
	let kept = 0;
	while (kept < text.length && text[kept] === whole[kept]) {
		kept += 1;
	}
	return (
		whole.endsWith(text.slice(kept)) &&
		whole.length - text.length <= Math.abs(text.length - held.length)
	);
}

/**
 * What belongs in the field when a change arrives after that. One that comes this soon without the
 * new text was made to the old: a key, or the correction iOS was highlighting, which it puts in as
 * Edit is tapped. Taken as it is, the field would lose the message, so only what it did to the
 * typed part is kept. Hearing the new text doesn't end this: SwiftUI says it before it shows it.
 */
export function withPutBack(put: PutBack, { madeAt, text }: Change): string {
	"worklet";
	const { at, held, typed, whole } = put;
	if (
		madeAt >= at + CLEAR_TAKES_MS ||
		text.startsWith(whole) ||
		isDeletion(put, text)
	) {
		return text;
	}
	const before = held.slice(0, held.length - typed.length);
	return text.startsWith(before)
		? whole.slice(0, whole.length - typed.length) + text.slice(before.length)
		: whole;
}
