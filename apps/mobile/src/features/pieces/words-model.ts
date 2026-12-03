/** What the composer holds: the words and the length (#998). */
export type Words = { description: string; lengthS: number };

/** The length the composer starts at: 1 min for an instrumental (#995 story 18). */
export const DEFAULT_LENGTH_S = 60;

/**
 * "Use these words" on a failed card (#998): the card's words and length,
 * exactly, and whether to ask first because the composer holds other words.
 */
export function reuseWords(
	current: Words,
	failed: Words
): { ask: boolean; words: Words } {
	const writing = current.description.trim();
	return {
		ask: writing.length > 0 && writing !== failed.description.trim(),
		words: { description: failed.description, lengthS: failed.lengthS },
	};
}
