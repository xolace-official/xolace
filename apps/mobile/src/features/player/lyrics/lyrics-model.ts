/**
 * The player's lyrics (#1006): a piece's stored word timings grouped into
 * phrase rows, and which row the music is on. Timing comes only from the
 * word timings, never an estimate.
 */

export type SungWord = { word: string; startMs: number; endMs: number };

export type LyricRow = {
	/** The index of its first word: stable while the words don't change. */
	key: string;
	text: string;
	startMs: number;
	endMs: number;
};

/** A pause this long between two words starts a new row. */
const PHRASE_GAP_MS = 500;
/** A word ending a sentence ends its row. */
const SENTENCE_END = /[.!?;:…]["'”’)]*$/;
/** The most a row holds: a phrase that fits the screen at the lyrics' size. */
const ROW_MAX_CHARS = 32;
const LINE_BREAK = /[\r\n]/;

export function lyricRows(words: readonly SungWord[]): LyricRow[] {
	const rows: LyricRow[] = [];
	let row: LyricRow | null = null;
	let closed = false;
	for (const [i, w] of words.entries()) {
		const word = w.word.trim();
		if (!word) {
			// A blank word still carries the line break it may stand for.
			closed ||= LINE_BREAK.test(w.word);
			continue;
		}
		if (
			row &&
			!closed &&
			!SENTENCE_END.test(row.text) &&
			row.text.length + 1 + word.length <= ROW_MAX_CHARS &&
			w.startMs - row.endMs < PHRASE_GAP_MS
		) {
			row.text = `${row.text} ${word}`;
			row.endMs = w.endMs;
		} else {
			row = { endMs: w.endMs, key: String(i), startMs: w.startMs, text: word };
			rows.push(row);
		}
		closed = LINE_BREAK.test(w.word);
	}
	return rows;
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
