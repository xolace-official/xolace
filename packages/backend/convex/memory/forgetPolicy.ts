import { mentionsAll, tokensOf, wordsOf } from "./itemPolicy";

const NEWLINE_RUN = /(\n+)/;
const SENTENCE_BREAK = /(?<=[.!?])\s+/;

// =============================================================
// WHAT A FORGET TAKES OUT OF AN EPISODE (#1080, ADR 0012). Pure.
//
// The session stays the user's, but its episode is rebuilt without what
// they asked Xolace to forget: every sentence their quote spans, and every
// sentence that says all of what the entry or the item said, in any order.
// The do-not-record list is what this reads, so every rebuild of an episode,
// whenever it runs, leaves the same words out.
// =============================================================

/** One do-not-record entry: their words, and the item's sentence if it had one. */
export interface ForgottenEntry {
	itemText?: string;
	/** Their quote of the item, when too short to be `text` (`shortQuote`). */
	quote?: string;
	/** The session a short quote was said in: where its sentence is. */
	sessionId?: string;
	text: string;
}

/**
 * The fewest distinct words (`wordsOf`) a quote needs to stand as a
 * do-not-record entry. Readers block whatever mentions all of an entry's
 * words, and extraction keeps quotes as short as it can: a quote of one name
 * ("Kofi") would refuse every later item about them and cut every sentence
 * naming them.
 */
export const MIN_QUOTE_WORDS = 3;

/**
 * The words a forgotten item's do-not-record entry blocks by: their quote
 * when it says enough to mean this item alone, else the item's sentence.
 */
export const entryText = (quote: string | undefined, itemText: string) =>
	quote && wordsOf(quote).size >= MIN_QUOTE_WORDS ? quote : itemText;

/**
 * The quote an entry keeps beside the item's sentence when it is too short to
 * block by: where their words were, for the sentence the item was read from.
 */
export const shortQuote = (quote: string | undefined, itemText: string) =>
	quote && entryText(quote, itemText) !== quote ? quote : undefined;

/**
 * Whether a sentence holding an entry's short quote says what its item says:
 * at least half of the item's words beyond the quote. "My brother Kofi moved
 * to Accra" does, for "Their brother Kofi lives in Accra"; "Kofi called me
 * today" does not. In the session the quote was said in, no such test is
 * made (`withoutForgotten`): an item may share no word with its source.
 */
function saysTheItem(sentence: string, quote: string, itemText: string) {
	const quoted = wordsOf(quote);
	const rest = [...wordsOf(itemText)].filter((w) => !quoted.has(w));
	const held = wordsOf(sentence);
	return (
		rest.length > 0 &&
		rest.filter((w) => held.has(w)).length >= Math.ceil(rest.length / 2)
	);
}

/**
 * A text without the sentences that hold anything in `entries`. With
 * `sessionId`, the session the text is from: every sentence there that holds
 * a short quote said in it goes, since one of them is what the item was read
 * from, however the item words it. Anywhere else such a sentence goes only
 * when it says what the item says (`saysTheItem`).
 */
export function withoutForgotten(
	text: string,
	entries: ForgottenEntry[],
	sessionId?: string
): string {
	if (entries.length === 0 || !text.trim()) {
		return text;
	}
	// Paragraphs, with the breaks between them, each split into sentences.
	const pieces = text.split(NEWLINE_RUN);
	const paragraphs = pieces
		.map((piece, i) => ({ breakBefore: pieces[i - 1] ?? "", piece }))
		.filter((_, i) => i % 2 === 0)
		.map(({ breakBefore, piece }) => ({
			breakBefore,
			sentences: piece.split(SENTENCE_BREAK).filter((s) => s.trim()),
		}));
	const sentences = paragraphs.flatMap((p) => p.sentences);
	const dropped = new Set<number>();
	for (const entry of entries) {
		for (const i of quoteSpan(sentences, entry.text)) {
			dropped.add(i);
		}
		if (entry.quote && entry.itemText) {
			for (const i of quoteSpan(sentences, entry.quote)) {
				if (
					(sessionId !== undefined && entry.sessionId === sessionId) ||
					saysTheItem(sentences[i] ?? "", entry.quote, entry.itemText)
				) {
					dropped.add(i);
				}
			}
		}
		const said = [entry.text, entry.itemText ?? ""]
			.map(wordsOf)
			.filter((words) => words.size > 0);
		sentences.forEach((sentence, i) => {
			if (said.some((words) => mentionsAll([sentence], words))) {
				dropped.add(i);
			}
		});
	}
	if (dropped.size === 0) {
		return text;
	}
	let index = 0;
	const kept: string[] = [];
	for (const paragraph of paragraphs) {
		const left = paragraph.sentences.filter(() => {
			const keep = !dropped.has(index);
			index += 1;
			return keep;
		});
		if (left.length > 0) {
			kept.push(
				(kept.length > 0 ? paragraph.breakBefore : "") + left.join(" ")
			);
		}
	}
	return kept.join("");
}

/**
 * Whether a text holds anything in `entries`: what a rebuild of it would take
 * out. The forget's scan (`memory/forget.ts`) picks the sessions to rebuild
 * by it, so it finds exactly what every rebuild removes.
 */
export const mentionsForgotten = (
	text: string,
	entries: ForgottenEntry[],
	sessionId?: string
): boolean => withoutForgotten(text, entries, sessionId) !== text;

/** A do-not-record row as the cut reads it. */
export const forgottenEntry = (row: {
	itemText?: string;
	quote?: string;
	sessionId?: string;
	text: string;
}): ForgottenEntry => ({
	itemText: row.itemText,
	quote: row.quote,
	sessionId: row.sessionId,
	text: row.text,
});

/** The sentences a quote runs across, word for word, wherever it appears. */
function quoteSpan(sentences: string[], quote: string): number[] {
	const wanted = tokensOf(quote);
	if (wanted.length === 0) {
		return [];
	}
	const tokens = sentences.flatMap((sentence, i) =>
		tokensOf(sentence).map((word) => ({ i, word }))
	);
	const span = new Set<number>();
	for (let start = 0; start + wanted.length <= tokens.length; start++) {
		if (wanted.every((word, k) => tokens[start + k]?.word === word)) {
			for (let k = 0; k < wanted.length; k++) {
				const at = tokens[start + k];
				if (at) {
					span.add(at.i);
				}
			}
		}
	}
	return [...span];
}
