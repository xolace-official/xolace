import { mentionsAll, tokensOf, wordsOf } from "./itemPolicy";

const NEWLINE_RUN = /(\n+)/;
const SENTENCE_BREAK = /(?<=[.!?])\s+/;

export interface ForgottenEntry {
	itemText?: string;
	quote?: string;
	sessionId?: string;
	text: string;
}

export const MIN_QUOTE_WORDS = 3;

export const entryText = (quote: string | undefined, itemText: string) =>
	quote && wordsOf(quote).size >= MIN_QUOTE_WORDS ? quote : itemText;

export const shortQuote = (quote: string | undefined, itemText: string) =>
	quote && entryText(quote, itemText) !== quote ? quote : undefined;

function saysTheItem(sentence: string, quote: string, itemText: string) {
	const quoted = wordsOf(quote);
	const rest = [...wordsOf(itemText)].filter((w) => !quoted.has(w));
	const held = wordsOf(sentence);
	return (
		rest.length > 0 &&
		rest.filter((w) => held.has(w)).length >= Math.ceil(rest.length / 2)
	);
}

export function withoutForgotten(
	text: string,
	entries: ForgottenEntry[],
	sessionId?: string
): string {
	if (entries.length === 0 || !text.trim()) {
		return text;
	}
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

export const mentionsForgotten = (
	text: string,
	entries: ForgottenEntry[],
	sessionId?: string
): boolean => withoutForgotten(text, entries, sessionId) !== text;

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
