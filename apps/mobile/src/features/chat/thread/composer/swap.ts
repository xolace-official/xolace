import type { Whose } from "../../outbox/drafts";
import {
	between,
	type Change,
	CLEAR_TAKES_MS,
	CORRECTS_WITHIN_MS,
} from "./change";

/** The text in the field, and the one it took the place of at `at`. */
export interface Swap {
	at: number;
	from: string;
	fromKey: Whose;
	key: Whose;
	text: string;
}

/** What a change makes of the field. */
export interface Heard {
	key: Whose;
	/** It was to the words that made way, which are these now. */
	late?: { key: Whose; text: string };
	text: string;
}

export function fieldWith(key: Whose, text: string): Swap {
	"worklet";
	return { at: 0, from: "", fromKey: key, key, text };
}

export function swapTo(
	{ key: fromKey, text: from }: Swap,
	{ at, key, text }: Pick<Swap, "at" | "key" | "text">
): Swap {
	"worklet";
	return { at, from, fromKey, key, text };
}

/**
 * Whether a change was made to the text that made way. Setting a text takes a moment to reach the
 * native field, and a key pressed meanwhile lands on the old one. The time alone says so before
 * and after that moment. Within it, a change is to the text it changes least.
 */
function isLate({ at, from, text: now }: Swap, { madeAt, text }: Change) {
	"worklet";
	if (madeAt < at) {
		return true;
	}
	if (madeAt >= at + CLEAR_TAKES_MS) {
		return false;
	}
	const toNow = between(now, text);
	// Nothing says that the old text is still itself: one letter off the new one, it was a delete.
	return toNow > between(from, text) && !(text === from && toNow === 1);
}

/**
 * Takes in a change. A key pressed after the swap was meant for the new text, so it goes there. The
 * rest of what is done to the old one, such as the correction iOS makes as Edit is tapped, stays
 * with the old one's words.
 */
export function landed(
	swap: Swap,
	change: Change
): { heard: Heard; swap: Swap } {
	"worklet";
	const { at, from, fromKey, key } = swap;
	const { madeAt, text } = change;
	if (!isLate(swap, change)) {
		return { heard: { key, text }, swap: { ...swap, text } };
	}
	const isKey = from === "" || madeAt >= at + CORRECTS_WITHIN_MS;
	if (isKey && text.startsWith(from)) {
		const now = swap.text + text.slice(from.length);
		return {
			heard: { key, text: now },
			swap: { ...swap, from: text, text: now },
		};
	}
	return {
		heard: { key, late: { key: fromKey, text }, text: swap.text },
		swap: { ...swap, from: text },
	};
}
