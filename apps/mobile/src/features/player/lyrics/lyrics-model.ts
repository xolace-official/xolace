/**
 * The player's lyrics (#1006): a piece's stored word timings grouped into
 * phrase rows, and which row the music is on. Timing comes only from the
 * word timings, never an estimate.
 */

export interface SungWord {
	endMs: number;
	startMs: number;
	word: string;
}

export interface LyricRow {
	endMs: number;
	/** The index of its first word: stable while the words don't change. */
	key: string;
	startMs: number;
	text: string;
}

/** A pause this long between two words starts a new phrase. */
const PHRASE_GAP_MS = 500;
/** A word ending a sentence ends its phrase. */
const SENTENCE_END = /[.!?…。！？]["'”’)]*$/;
/** A word ending a clause may end its row, once the row has some length. */
const CLAUSE_END = /[,;:，、；：—–]["'”’)]*$/;
/** The shortest row a clause break leaves behind. */
const MIN_CLAUSE_ROW = 8;
const LINE_BREAK = /[\r\n]/;
/**
 * The most a row holds at the default text size: what one line of the
 * stage fits (measured on an iPhone 17, about 24 at the 1.25 cap).
 */
const ROW_MAX_CHARS = 30;
/** Between two rows at the default text size: the redesign's module gap. */
const ROW_GAP = 14;
/** The lyrics are display type, so they stop growing here (`DISPLAY_MAX_SCALE`). */
const LYRICS_MAX_SCALE = 1.25;

interface Word {
	endMs: number;
	i: number;
	startMs: number;
	text: string;
}

/**
 * How long a row may be and how far apart rows sit at the reader's text
 * size: shorter rows and a wider gap as the text grows, up to its cap.
 */
export function lyricsMeasure(fontScale: number): {
	rowChars: number;
	rowGap: number;
} {
	const scale = Math.min(Math.max(fontScale, 1), LYRICS_MAX_SCALE);
	return {
		rowChars: Math.floor(ROW_MAX_CHARS / scale),
		rowGap: Math.round(ROW_GAP * scale),
	};
}

/** The words a singer runs together: ended by a pause, a sentence or a line break. */
function phrases(words: readonly SungWord[]): Word[][] {
	const out: Word[][] = [];
	let phrase: Word[] = [];
	let closed = false;
	for (const [i, w] of words.entries()) {
		const text = w.word.trim();
		const broke = LINE_BREAK.test(w.word);
		if (!text) {
			closed ||= broke;
			continue;
		}
		const last = phrase.at(-1);
		if (
			last &&
			(closed ||
				SENTENCE_END.test(last.text) ||
				w.startMs - last.endMs >= PHRASE_GAP_MS)
		) {
			out.push(phrase);
			phrase = [];
		}
		phrase.push({ endMs: w.endMs, i, startMs: w.startMs, text });
		closed = broke;
	}
	if (phrase.length > 0) {
		out.push(phrase);
	}
	return out;
}

const charsOf = (words: readonly Word[]) =>
	words.reduce((n, w, k) => n + w.text.length + (k > 0 ? 1 : 0), 0);

/** The length that splits what's left of a phrase into the fewest even rows. */
function evenBudget(rest: readonly Word[], max: number): number {
	const chars = charsOf(rest);
	const rows = Math.max(1, Math.ceil(chars / max));
	return Math.min(max, Math.max(1, Math.ceil(chars / rows)));
}

/**
 * One phrase as rows of about even length, so a phrase just past a row
 * doesn't leave one word on its own. A clause ends a row once the row has
 * some length; a row may run past the even length (never past `max`) to
 * reach a clause's end.
 */
function balancedRows(phrase: readonly Word[], max: number): Word[][] {
	const out: Word[][] = [];
	let row: Word[] = [];
	let budget = evenBudget(phrase, max);
	for (const [k, word] of phrase.entries()) {
		const clause = CLAUSE_END.test(word.text);
		const length = charsOf([...row, word]);
		if (row.length > 0 && length > budget && !(clause && length <= max)) {
			out.push(row);
			row = [];
			budget = evenBudget(phrase.slice(k), max);
		}
		row.push(word);
		if (
			clause &&
			k < phrase.length - 1 &&
			charsOf(row) >= Math.max(MIN_CLAUSE_ROW, budget / 2)
		) {
			out.push(row);
			row = [];
			budget = evenBudget(phrase.slice(k + 1), max);
		}
	}
	if (row.length > 0) {
		out.push(row);
	}
	return out;
}

/**
 * A piece's words as phrase rows: a phrase is what the singer runs
 * together, split into rows of about even length that fit `maxChars`.
 */
export function lyricRows(
	words: readonly SungWord[],
	maxChars = ROW_MAX_CHARS
): LyricRow[] {
	return phrases(words)
		.flatMap((phrase) => balancedRows(phrase, maxChars))
		.flatMap((row) => {
			const [first] = row;
			const last = row.at(-1);
			if (!(first && last)) {
				return [];
			}
			return [
				{
					endMs: last.endMs,
					key: String(first.i),
					startMs: first.startMs,
					text: row.map((w) => w.text).join(" "),
				},
			];
		});
}

/**
 * The row the music is on: the last one whose first word has started, held
 * through the pause after it; -1 before the first is sung.
 */
export function currentRow(rows: readonly LyricRow[], atMs: number): number {
	let at = -1;
	for (const [i, row] of rows.entries()) {
		if (row.startMs > atMs) {
			break;
		}
		at = i;
	}
	return at;
}
