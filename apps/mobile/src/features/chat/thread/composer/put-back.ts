import type { BlockedMessage } from "./blocked-edit";
import { type Change, CLEAR_TAKES_MS } from "./change";

/** A blocked message put back in the field to edit, ahead of what was `typed` there. */
export interface PutBack {
	at: number;
	/** The field's text until then. */
	held: string;
	/** Its words as they went in. */
	message: BlockedMessage | null;
	/** By message, the changed words of those that made way for another. */
	reworded: Record<string, string>;
	typed: string;
	whole: string;
}

export const NOTHING_PUT: PutBack = {
	at: 0,
	held: "",
	message: null,
	reworded: {},
	typed: "",
	whole: "",
};

/** The field's text as the message's own words and what else is typed there. */
function apart(
	{ message, typed }: PutBack,
	held: string
): { own: string; rest: string } {
	"worklet";
	if (!message) {
		return { own: "", rest: held };
	}
	if (typed !== "" && held.startsWith(`${message.text}\n`)) {
		return { own: message.text, rest: held.slice(message.text.length + 1) };
	}
	if (typed !== "" && held.endsWith(`\n${typed}`)) {
		return { own: held.slice(0, -typed.length - 1), rest: typed };
	}
	return { own: held, rest: "" };
}

/**
 * Puts a message ahead of what the field `held`. One already being edited makes way: a send
 * replaces one blocked message, so the field never holds the words of two.
 */
export function putAhead(
	before: PutBack,
	message: BlockedMessage,
	held: string,
	at: number
): PutBack {
	"worklet";
	const { itemId } = message;
	// Put back again after the field was emptied: what is there now was typed since.
	const again = before.message?.itemId === itemId;
	const { own, rest } = again ? { own: "", rest: held } : apart(before, held);
	const reworded = { ...before.reworded };
	if (before.message) {
		reworded[before.message.itemId] = own;
	}
	const text = reworded[itemId] || message.text;
	const typed = rest.trim() === "" ? "" : rest;
	return {
		at,
		held,
		message: { itemId, text },
		reworded,
		typed,
		whole: typed === "" ? text : `${text}\n${typed}`,
	};
}

/**
 * What belongs in the field when a change arrives after that. One that comes this soon without the
 * new text was made to the old: a key, or the correction iOS was highlighting, which it puts in as
 * Edit is tapped. Taken as it is, the field would lose the message, so only what it did to the
 * typed part is kept.
 */
export function withPutBack(
	{ at, held, typed, whole }: PutBack,
	{ madeAt, text }: Change
): string {
	"worklet";
	if (madeAt >= at + CLEAR_TAKES_MS || text.startsWith(whole)) {
		return text;
	}
	const before = held.slice(0, held.length - typed.length);
	return text.startsWith(before)
		? whole.slice(0, whole.length - typed.length) + text.slice(before.length)
		: whole;
}
