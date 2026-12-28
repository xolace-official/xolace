import type { Opening } from "../../sessions/opening";

/** The opening as a quoted fact. JSON-quoted, so its text can't close the quote. */
export const openingFact = ({ kind, text }: Opening): string =>
	kind === "line"
		? `Before writing they were shown a line of their own, written another time: ${JSON.stringify(text)}`
		: `Before they wrote, Xolace asked: ${JSON.stringify(text)}`;

const whose = ({ kind }: Opening): string =>
	kind === "line"
		? "It is not what they are saying now."
		: "Those are Xolace's words, never theirs.";

export const openingForClassifier = (opening: Opening): string =>
	`[Background, not part of the input. ${openingFact(opening)}. ${whose(opening)} Use it only to understand what a short answer is about. If the input is about something else, ignore it. Classify only the input between the --- lines: a heavy question is not a heavy answer, so take no emotion, intensity, risk or userLanguageTags from this.]`;

export const openingForMirror = (opening: Opening): string =>
	`[Background, not something they said now. ${openingFact(opening)}. ${whose(opening)} Use it only to understand what a short answer is about. Their words below always win: if they wrote about something else, ignore this completely. Never quote it, mention it, or present anything in it as what they said or feel now. Answer in the language of their words, whatever language this is in.]`;

export const openingForMemory = (opening: Opening): string =>
	`(background, never something to record: ${openingFact(opening)})`;

/**
 * The classifier's "their words", without any it lifted from the opening: they
 * are shown and kept as the user's own (the mirror, the distiller, memory).
 */
export function withoutOpeningWords(
	tags: string[],
	opening: Opening | undefined,
	entry: string
): string[] {
	if (!opening) {
		return tags;
	}
	const shown = opening.text.toLowerCase();
	const said = entry.toLowerCase();
	return tags.filter((tag) => {
		const words = tag.toLowerCase();
		return said.includes(words) || !shown.includes(words);
	});
}
